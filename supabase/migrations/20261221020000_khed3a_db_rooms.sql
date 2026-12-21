-- Khed3a DB rooms system (Phase 1 of the realtime gaming consolidation).
--
-- Mirrors the Guess the Number `gtn_*` conventions on the shared project
-- "m1ckey real time gaming" (tggilftggqetcxiadxwd):
--   * SELECT-only RLS for members; every write goes through a
--     SECURITY DEFINER RPC that requires a permanent (non-anonymous) account.
--   * Host-authoritative RoomState snapshot stored in khed3a_rooms.state,
--     versioned by state_version; private Broadcast invalidations on
--     `khed3a-room:{room_id}:{realtime_epoch}` with payload {version, phase}.
--   * Membership/authority changes bump realtime_epoch and broadcast on the
--     OLD epoch topic so subscribed clients refetch and resubscribe.
--   * Answers are recorded server-side by khed3a_submit_answer (keyed by
--     auth.uid(), so a guest cannot forge another player's answer); the host
--     client scores pending answers and folds them in via khed3a_push_state,
--     whose merge rules preserve answers recorded after the host's last read.
--   * Host migration: explicit leave promotes immediately; a host whose
--     heartbeat is stale (>90s) is replaced by the earliest-joined fresh
--     member inside khed3a_read_room / khed3a_heartbeat.
--   * Rooms expire after 3h of inactivity (host heartbeat/push renews);
--     a per-minute pg_cron job deletes expired rooms, same as gtn.
--
-- Additive only: no gtn_* object is touched.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.khed3a_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z2-9]{6}$'),
  host_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'lobby'
    CHECK (status IN ('lobby', 'playing', 'reveal', 'leaderboard', 'closed', 'expired')),
  config jsonb NOT NULL DEFAULT '{"totalRounds": 5, "category": "all"}'::jsonb,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  state_version bigint NOT NULL DEFAULT 0,
  realtime_epoch bigint NOT NULL DEFAULT 0,
  phase_started_at timestamptz,
  max_players integer NOT NULL DEFAULT 6 CHECK (max_players BETWEEN 2 AND 6),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '3 hours'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_khed3a_rooms_host_id ON public.khed3a_rooms (host_id);
CREATE INDEX IF NOT EXISTS idx_khed3a_rooms_expires_at ON public.khed3a_rooms (expires_at);
CREATE INDEX IF NOT EXISTS idx_khed3a_rooms_status_expires ON public.khed3a_rooms (status, expires_at);

CREATE TABLE IF NOT EXISTS public.khed3a_room_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.khed3a_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 20),
  role text NOT NULL CHECK (role IN ('host', 'guest')),
  connection_status text NOT NULL DEFAULT 'online' CHECK (connection_status IN ('online', 'offline')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  score integer NOT NULL DEFAULT 0,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_khed3a_room_members_room_id ON public.khed3a_room_members (room_id);
CREATE INDEX IF NOT EXISTS idx_khed3a_room_members_user_id ON public.khed3a_room_members (user_id);

-- ---------------------------------------------------------------------------
-- Auth / membership helpers (mirror gtn_require_account et al.)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.khed3a_require_account()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Account required';
  END IF;
  IF coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Account required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    RAISE EXCEPTION 'Account profile missing';
  END IF;
  RETURN v_uid;
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_is_room_member(p_room_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p_user_id = (SELECT auth.uid()) AND NOT coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) AND EXISTS (
    SELECT 1 FROM public.khed3a_room_members WHERE room_id = p_room_id AND user_id = p_user_id
  );
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_can_receive_room(p_topic text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.khed3a_rooms r
    WHERE r.id = CASE WHEN p_topic ~ '^khed3a-room:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9]{1,19}$'
                    THEN split_part(p_topic, ':', 2)::uuid END
      AND r.realtime_epoch::text = split_part(p_topic, ':', 3)
      AND public.khed3a_is_room_member(r.id, auth.uid())
      AND NOT coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
  );
$function$;

-- ---------------------------------------------------------------------------
-- Internal helpers (not granted to authenticated)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.khed3a_validate_config(p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_rounds int;
  v_category text;
BEGIN
  v_rounds := coalesce((p_config ->> 'totalRounds')::int, 5);
  IF v_rounds NOT IN (5, 10, 15) THEN
    v_rounds := 5;
  END IF;
  v_category := coalesce(p_config ->> 'category', 'all');
  IF v_category NOT IN ('all', 'logic', 'pattern', 'detective', 'emoji') THEN
    v_category := 'all';
  END IF;
  RETURN jsonb_build_object('totalRounds', v_rounds, 'category', v_category);
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_initial_state(p_code text, p_host_id uuid, p_host_name text, p_config jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'roomCode', p_code,
    'hostId', p_host_id::text,
    'phase', 'lobby',
    'settings', p_config,
    'riddleIds', '[]'::jsonb,
    'currentRound', 0,
    'phaseDurationMs', 0,
    'phaseToken', 0,
    'roundAnswers', '{}'::jsonb,
    'scores', '{}'::jsonb,
    'playerNames', jsonb_build_object(p_host_id::text, p_host_name),
    'lifelineUsedBy', '[]'::jsonb
  );
$function$;

-- Promote the earliest-joined fresh member when the host is gone or stale.
-- Caller must already hold (or take) the room row lock via this function.
CREATE OR REPLACE FUNCTION public.khed3a_maybe_promote_host(p_room_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_room public.khed3a_rooms%ROWTYPE;
  v_host_seen timestamptz;
  v_candidate uuid;
BEGIN
  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND OR v_room.status IN ('closed', 'expired') THEN
    RETURN v_room.host_id;
  END IF;

  SELECT last_seen_at INTO v_host_seen
  FROM public.khed3a_room_members
  WHERE room_id = p_room_id AND user_id = v_room.host_id;

  IF v_host_seen IS NOT NULL AND v_host_seen >= now() - interval '90 seconds' THEN
    RETURN v_room.host_id;
  END IF;

  SELECT user_id INTO v_candidate
  FROM public.khed3a_room_members
  WHERE room_id = p_room_id
    AND user_id <> v_room.host_id
    AND last_seen_at >= now() - interval '90 seconds'
  ORDER BY joined_at ASC, id ASC
  LIMIT 1;

  IF v_candidate IS NULL THEN
    RETURN v_room.host_id;
  END IF;

  UPDATE public.khed3a_room_members SET role = 'guest'
  WHERE room_id = p_room_id AND user_id = v_room.host_id;
  UPDATE public.khed3a_room_members SET role = 'host'
  WHERE room_id = p_room_id AND user_id = v_candidate;

  UPDATE public.khed3a_rooms
  SET host_id = v_candidate,
      state = jsonb_set(state, '{hostId}', to_jsonb(v_candidate::text)),
      state_version = state_version + 1
  WHERE id = p_room_id;

  RETURN v_candidate;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Room lifecycle RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.khed3a_create_room(p_display_name text DEFAULT NULL, p_config jsonb DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_cfg jsonb;
  v_name text;
  v_code text;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_room_id uuid;
  v_attempts int := 0;
  i int;
BEGIN
  v_cfg := public.khed3a_validate_config(coalesce(p_config, '{}'::jsonb));

  v_name := coalesce(
    nullif(btrim(coalesce(p_display_name, '')), ''),
    (SELECT nullif(btrim(display_name), '') FROM public.profiles WHERE id = v_uid),
    'لاعب'
  );
  v_name := left(v_name, 20);

  LOOP
    v_attempts := v_attempts + 1;
    v_code := '';
    FOR i IN 1..6 LOOP
      v_code := v_code || substr(v_alphabet, 1 + (get_byte(gen_random_bytes(1), 0) % length(v_alphabet)), 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.khed3a_rooms WHERE code = v_code);
    IF v_attempts > 20 THEN
      RAISE EXCEPTION 'Failed to generate unique room code';
    END IF;
  END LOOP;

  INSERT INTO public.khed3a_rooms (code, host_id, status, config, state)
  VALUES (v_code, v_uid, 'lobby', v_cfg, public.khed3a_initial_state(v_code, v_uid, v_name, v_cfg))
  RETURNING id INTO v_room_id;

  INSERT INTO public.khed3a_room_members (room_id, user_id, display_name, role, connection_status)
  VALUES (v_room_id, v_uid, v_name, 'host', 'online');

  RETURN jsonb_build_object(
    'roomId', v_room_id,
    'code', v_code,
    'status', 'lobby',
    'stateVersion', 0,
    'realtimeEpoch', 0
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_join_room(p_code text, p_display_name text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_norm_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_room public.khed3a_rooms%ROWTYPE;
  v_name text;
  v_member_count int;
  v_version bigint;
  v_epoch bigint;
BEGIN
  SELECT * INTO v_room FROM public.khed3a_rooms WHERE code = v_norm_code FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;

  IF v_room.expires_at <= now() AND v_room.status NOT IN ('closed', 'expired') THEN
    UPDATE public.khed3a_rooms SET status = 'expired' WHERE id = v_room.id;
    RAISE EXCEPTION 'Room invitation has expired';
  END IF;

  IF v_room.status IN ('closed', 'expired') THEN
    RAISE EXCEPTION 'Room is no longer active';
  END IF;

  v_name := coalesce(
    nullif(btrim(coalesce(p_display_name, '')), ''),
    (SELECT nullif(btrim(display_name), '') FROM public.profiles WHERE id = v_uid),
    'لاعب'
  );
  v_name := left(v_name, 20);

  -- Rejoin: already a member (refresh / reconnect).
  IF EXISTS (SELECT 1 FROM public.khed3a_room_members WHERE room_id = v_room.id AND user_id = v_uid) THEN
    UPDATE public.khed3a_room_members
    SET connection_status = 'online', last_seen_at = now(),
        display_name = CASE WHEN nullif(btrim(coalesce(p_display_name, '')), '') IS NOT NULL
                            THEN v_name ELSE display_name END
    WHERE room_id = v_room.id AND user_id = v_uid;

    UPDATE public.khed3a_rooms
    SET state = jsonb_set(state, ARRAY['playerNames', v_uid::text], to_jsonb(v_name)),
        state_version = state_version + 1
    WHERE id = v_room.id
    RETURNING state_version, realtime_epoch INTO v_version, v_epoch;

    RETURN jsonb_build_object(
      'roomId', v_room.id,
      'code', v_room.code,
      'status', v_room.status,
      'rejoined', true,
      'stateVersion', v_version,
      'realtimeEpoch', v_epoch
    );
  END IF;

  SELECT count(*) INTO v_member_count FROM public.khed3a_room_members WHERE room_id = v_room.id;
  IF v_member_count >= v_room.max_players THEN
    RAISE EXCEPTION 'Room is full';
  END IF;

  INSERT INTO public.khed3a_room_members (room_id, user_id, display_name, role, connection_status)
  VALUES (v_room.id, v_uid, v_name, 'guest', 'online');

  UPDATE public.khed3a_rooms
  SET state = jsonb_set(state, ARRAY['playerNames', v_uid::text], to_jsonb(v_name)),
      state_version = state_version + 1
  WHERE id = v_room.id
  RETURNING state_version, realtime_epoch INTO v_version, v_epoch;

  RETURN jsonb_build_object(
    'roomId', v_room.id,
    'code', v_room.code,
    'status', v_room.status,
    'rejoined', false,
    'stateVersion', v_version,
    'realtimeEpoch', v_epoch
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_read_room(p_room_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_room public.khed3a_rooms%ROWTYPE;
BEGIN
  IF NOT public.khed3a_is_room_member(p_room_id, v_uid) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_room.expires_at <= now() AND v_room.status NOT IN ('closed', 'expired') THEN
    UPDATE public.khed3a_rooms SET status = 'expired' WHERE id = p_room_id
    RETURNING * INTO v_room;
  ELSIF v_room.status NOT IN ('closed', 'expired') THEN
    PERFORM public.khed3a_maybe_promote_host(p_room_id);
    SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id;
  END IF;

  RETURN jsonb_build_object(
    'room', jsonb_build_object(
      'id', v_room.id,
      'code', v_room.code,
      'host_id', v_room.host_id,
      'status', v_room.status,
      'config', v_room.config,
      'state', v_room.state,
      'state_version', v_room.state_version,
      'realtime_epoch', v_room.realtime_epoch,
      'phase_started_at', v_room.phase_started_at,
      'max_players', v_room.max_players,
      'expires_at', v_room.expires_at
    ),
    'members', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'display_name', m.display_name,
        'role', m.role,
        'connection_status', m.connection_status,
        'score', m.score,
        'joined_at', m.joined_at,
        'last_seen_at', m.last_seen_at,
        'avatar_seed', pr.avatar_seed
      ) ORDER BY m.joined_at ASC, m.id ASC)
      FROM public.khed3a_room_members m
      JOIN public.profiles pr ON pr.id = m.user_id
      WHERE m.room_id = v_room.id
    ), '[]'::jsonb),
    'me', jsonb_build_object(
      'user_id', v_uid,
      'role', (SELECT role FROM public.khed3a_room_members WHERE room_id = v_room.id AND user_id = v_uid)
    ),
    'serverNow', now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_read_room_version(p_room_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
BEGIN
  IF NOT public.khed3a_is_room_member(p_room_id, v_uid) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'stateVersion', state_version,
      'realtimeEpoch', realtime_epoch,
      'hostId', host_id,
      'status', status
    )
    FROM public.khed3a_rooms WHERE id = p_room_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_push_state(p_room_id uuid, p_state jsonb, p_expected_version bigint DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_room public.khed3a_rooms%ROWTYPE;
  v_state jsonb;
  v_phase text;
  v_key text;
  v_val jsonb;
  v_merged_answers jsonb;
  v_merged_lifeline jsonb;
BEGIN
  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;
  IF v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the host can push state';
  END IF;
  IF v_room.status IN ('closed', 'expired') THEN
    RAISE EXCEPTION 'Room is no longer active';
  END IF;
  IF p_state IS NULL OR jsonb_typeof(p_state) <> 'object' THEN
    RAISE EXCEPTION 'Invalid room state';
  END IF;
  v_phase := p_state ->> 'phase';
  IF v_phase NOT IN ('lobby', 'playing', 'reveal', 'leaderboard') THEN
    RAISE EXCEPTION 'Invalid room state';
  END IF;

  -- Optimistic concurrency: a stale host push must not clobber newer answers.
  IF p_expected_version IS NOT NULL AND p_expected_version <> v_room.state_version THEN
    RETURN jsonb_build_object(
      'ok', false,
      'conflict', true,
      'stateVersion', v_room.state_version,
      'realtimeEpoch', v_room.realtime_epoch,
      'state', v_room.state
    );
  END IF;

  v_state := p_state;

  -- Server truth wins for identity fields.
  v_state := jsonb_set(v_state, '{hostId}', to_jsonb(v_room.host_id::text));
  v_state := jsonb_set(v_state, '{roomCode}', to_jsonb(v_room.code));

  -- playerNames: keep names merged server-side (e.g. a fresh join) under the
  -- host's copy.
  v_state := jsonb_set(
    v_state, '{playerNames}',
    coalesce(v_room.state -> 'playerNames', '{}'::jsonb) || coalesce(v_state -> 'playerNames', '{}'::jsonb)
  );

  -- lifelineUsedBy is append-only: union both sides.
  SELECT coalesce(jsonb_agg(DISTINCT x), '[]'::jsonb) INTO v_merged_lifeline
  FROM (
    SELECT jsonb_array_elements_text(coalesce(v_room.state -> 'lifelineUsedBy', '[]'::jsonb)) AS x
    UNION
    SELECT jsonb_array_elements_text(coalesce(v_state -> 'lifelineUsedBy', '[]'::jsonb)) AS x
  ) s;
  v_state := jsonb_set(v_state, '{lifelineUsedBy}', v_merged_lifeline);

  -- roundAnswers: preserve server-recorded pending answers for the current
  -- round that the host has not folded in yet.
  IF (v_state ->> 'currentRound') IS NOT DISTINCT FROM (v_room.state ->> 'currentRound')
     AND v_phase IN ('playing', 'reveal') THEN
    v_merged_answers := coalesce(v_state -> 'roundAnswers', '{}'::jsonb);
    FOR v_key, v_val IN SELECT * FROM jsonb_each(coalesce(v_room.state -> 'roundAnswers', '{}'::jsonb)) LOOP
      IF coalesce((v_val ->> 'pendingScore')::boolean, false)
         AND NOT (v_merged_answers ? v_key) THEN
        v_merged_answers := jsonb_set(v_merged_answers, ARRAY[v_key], v_val);
      END IF;
    END LOOP;
    v_state := jsonb_set(v_state, '{roundAnswers}', v_merged_answers);
  END IF;

  UPDATE public.khed3a_rooms
  SET state = v_state,
      status = v_phase,
      config = public.khed3a_validate_config(v_state -> 'settings'),
      phase_started_at = CASE
        WHEN (v_state ->> 'phaseToken') IS DISTINCT FROM (v_room.state ->> 'phaseToken') THEN now()
        ELSE phase_started_at END,
      state_version = state_version + 1,
      expires_at = greatest(expires_at, now() + interval '3 hours')
  WHERE id = p_room_id
  RETURNING * INTO v_room;

  -- Denormalized member scores for cheap leaderboard reads.
  UPDATE public.khed3a_room_members m
  SET score = (v_state -> 'scores' ->> m.user_id::text)::int
  WHERE m.room_id = p_room_id
    AND (v_state -> 'scores') ? m.user_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'stateVersion', v_room.state_version,
    'realtimeEpoch', v_room.realtime_epoch
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_submit_answer(p_room_id uuid, p_round_index integer, p_option_index integer, p_elapsed_ms integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_room public.khed3a_rooms%ROWTYPE;
  v_elapsed int;
  v_server_elapsed int;
  v_version bigint;
  v_answered int;
  v_members int;
BEGIN
  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;
  IF NOT public.khed3a_is_room_member(p_room_id, v_uid) THEN
    RAISE EXCEPTION 'Not a member of this room';
  END IF;
  IF v_room.status <> 'playing' OR (v_room.state ->> 'phase') <> 'playing' THEN
    RAISE EXCEPTION 'Round is not accepting answers';
  END IF;
  IF p_round_index IS NULL OR p_round_index <> (v_room.state ->> 'currentRound')::int THEN
    RAISE EXCEPTION 'Round already closed';
  END IF;
  IF p_option_index IS NULL OR p_option_index < 0 OR p_option_index > 3 THEN
    RAISE EXCEPTION 'Invalid answer option';
  END IF;
  IF coalesce(v_room.state -> 'roundAnswers', '{}'::jsonb) ? v_uid::text THEN
    RAISE EXCEPTION 'Already answered this round';
  END IF;

  v_elapsed := least(15000, greatest(0, coalesce(p_elapsed_ms, 0)));
  IF v_room.phase_started_at IS NOT NULL THEN
    v_server_elapsed := floor(extract(epoch FROM (now() - v_room.phase_started_at)) * 1000)::int;
    v_elapsed := least(v_elapsed, greatest(0, v_server_elapsed + 1000));
  END IF;

  UPDATE public.khed3a_rooms
  SET state = jsonb_set(
        state,
        ARRAY['roundAnswers', v_uid::text],
        jsonb_build_object(
          'optionIndex', p_option_index,
          'elapsedMs', v_elapsed,
          'pointsEarned', 0,
          'isCorrect', false,
          'pendingScore', true
        )
      ),
      state_version = state_version + 1
  WHERE id = p_room_id
  RETURNING state_version INTO v_version;

  SELECT count(*) INTO v_answered
  FROM jsonb_object_keys((
    SELECT coalesce(state -> 'roundAnswers', '{}'::jsonb) FROM public.khed3a_rooms WHERE id = p_room_id
  ));
  SELECT count(*) INTO v_members FROM public.khed3a_room_members WHERE room_id = p_room_id;

  RETURN jsonb_build_object(
    'ok', true,
    'stateVersion', v_version,
    'answeredCount', v_answered,
    'memberCount', v_members
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_use_lifeline(p_room_id uuid, p_round_index integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_room public.khed3a_rooms%ROWTYPE;
  v_version bigint;
BEGIN
  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;
  IF NOT public.khed3a_is_room_member(p_room_id, v_uid) THEN
    RAISE EXCEPTION 'Not a member of this room';
  END IF;
  IF v_room.status <> 'playing' OR (v_room.state ->> 'phase') <> 'playing' THEN
    RAISE EXCEPTION 'Round is not accepting answers';
  END IF;
  IF p_round_index IS NULL OR p_round_index <> (v_room.state ->> 'currentRound')::int THEN
    RAISE EXCEPTION 'Round already closed';
  END IF;
  IF coalesce(v_room.state -> 'roundAnswers', '{}'::jsonb) ? v_uid::text THEN
    RAISE EXCEPTION 'Already answered this round';
  END IF;
  IF coalesce(v_room.state -> 'lifelineUsedBy', '[]'::jsonb) @> to_jsonb(v_uid::text) THEN
    RAISE EXCEPTION 'Lifeline already used';
  END IF;

  UPDATE public.khed3a_rooms
  SET state = jsonb_set(
        state,
        '{lifelineUsedBy}',
        coalesce(state -> 'lifelineUsedBy', '[]'::jsonb) || to_jsonb(v_uid::text)
      ),
      state_version = state_version + 1
  WHERE id = p_room_id
  RETURNING state_version INTO v_version;

  RETURN jsonb_build_object('ok', true, 'stateVersion', v_version);
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_leave_room(p_room_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_room public.khed3a_rooms%ROWTYPE;
  v_was_host boolean;
  v_remaining int;
  v_candidate uuid;
BEGIN
  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found';
  END IF;
  IF NOT public.khed3a_is_room_member(p_room_id, v_uid) THEN
    RAISE EXCEPTION 'Not a member of this room';
  END IF;

  v_was_host := (v_room.host_id = v_uid);

  DELETE FROM public.khed3a_room_members WHERE room_id = p_room_id AND user_id = v_uid;

  SELECT count(*) INTO v_remaining FROM public.khed3a_room_members WHERE room_id = p_room_id;
  IF v_remaining = 0 THEN
    DELETE FROM public.khed3a_rooms WHERE id = p_room_id;
    RETURN jsonb_build_object('action', 'closed');
  END IF;

  IF v_was_host THEN
    SELECT user_id INTO v_candidate
    FROM public.khed3a_room_members
    WHERE room_id = p_room_id
    ORDER BY (last_seen_at >= now() - interval '90 seconds') DESC, joined_at ASC, id ASC
    LIMIT 1;

    UPDATE public.khed3a_room_members SET role = 'host'
    WHERE room_id = p_room_id AND user_id = v_candidate;

    UPDATE public.khed3a_rooms
    SET host_id = v_candidate,
        state = jsonb_set(state, '{hostId}', to_jsonb(v_candidate::text)),
        state_version = state_version + 1
    WHERE id = p_room_id;

    RETURN jsonb_build_object('action', 'promoted', 'newHostId', v_candidate);
  END IF;

  RETURN jsonb_build_object('action', 'left');
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_heartbeat(p_room_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := public.khed3a_require_account();
  v_room public.khed3a_rooms%ROWTYPE;
BEGIN
  UPDATE public.khed3a_room_members
  SET connection_status = 'online', last_seen_at = now()
  WHERE room_id = p_room_id AND user_id = v_uid;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_room FROM public.khed3a_rooms WHERE id = p_room_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_room.host_id = v_uid AND v_room.status NOT IN ('closed', 'expired') THEN
    UPDATE public.khed3a_rooms
    SET expires_at = greatest(expires_at, now() + interval '3 hours')
    WHERE id = p_room_id AND expires_at > now();
  END IF;

  PERFORM public.khed3a_maybe_promote_host(p_room_id);

  RETURN (
    SELECT jsonb_build_object(
      'stateVersion', state_version,
      'realtimeEpoch', realtime_epoch,
      'hostId', host_id,
      'status', status
    )
    FROM public.khed3a_rooms WHERE id = p_room_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_renew_room(p_room_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  UPDATE public.khed3a_rooms
  SET expires_at = now() + interval '3 hours'
  WHERE id = p_room_id AND host_id = (SELECT auth.uid()) AND NOT coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
    AND status IN ('lobby', 'playing', 'reveal', 'leaderboard')
    AND expires_at > now() AND expires_at <= now() + interval '2 hours 59 minutes 35 seconds';
$function$;

CREATE OR REPLACE FUNCTION public.khed3a_cleanup_expired_rooms()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  deleted_count int;
BEGIN
  WITH expired AS (
    SELECT id FROM public.khed3a_rooms WHERE expires_at <= now()
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.khed3a_rooms r USING expired WHERE r.id = expired.id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Broadcast invalidation trigger (mirror gtn_emit_room_invalidation)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.khed3a_emit_room_invalidation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  target uuid;
  epoch bigint;
  version bigint;
  phase text;
  evt text;
BEGIN
  IF TG_TABLE_NAME = 'khed3a_rooms' THEN
    IF TG_OP = 'DELETE' THEN
      target := OLD.id;
      epoch := OLD.realtime_epoch;
      version := OLD.state_version + 1;
      phase := 'closed';
      evt := 'room';
    ELSE
      -- Only state/status changes broadcast from here; epoch/version-only
      -- bumps are announced by the members trigger on the old-epoch topic.
      IF NEW.state IS NOT DISTINCT FROM OLD.state AND NEW.status = OLD.status THEN
        RETURN NULL;
      END IF;
      IF NEW.realtime_epoch <> OLD.realtime_epoch THEN
        RETURN NULL;
      END IF;
      target := NEW.id;
      epoch := NEW.realtime_epoch;
      version := NEW.state_version;
      phase := NEW.state ->> 'phase';
      evt := 'room';
    END IF;
  ELSE
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END;
    evt := 'members';
    IF TG_OP = 'UPDATE'
       AND NEW.role = OLD.role
       AND NEW.connection_status = OLD.connection_status
       AND NEW.display_name = OLD.display_name THEN
      RETURN NULL; -- heartbeat (last_seen_at) and score mirrors stay silent
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.role = OLD.role THEN
      UPDATE public.khed3a_rooms
      SET state_version = state_version + 1
      WHERE id = target
      RETURNING realtime_epoch, state_version, state ->> 'phase' INTO epoch, version, phase;
    ELSE
      -- Membership or authority changed: bump epoch, announce on the OLD topic
      -- so current subscribers refetch and resubscribe to the new one.
      UPDATE public.khed3a_rooms
      SET realtime_epoch = realtime_epoch + 1, state_version = state_version + 1
      WHERE id = target
      RETURNING realtime_epoch - 1, state_version, state ->> 'phase' INTO epoch, version, phase;
    END IF;
    IF version IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  -- Delivery is advisory. Neither a Realtime outage nor an absent message
  -- partition can abort gameplay; clients also poll by version.
  BEGIN
    PERFORM realtime.send(
      jsonb_build_object('version', version, 'phase', phase),
      evt,
      'khed3a-room:' || target || ':' || epoch,
      true
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Khed3a room broadcast failed (%)', SQLSTATE;
  END;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS broadcast_khed3a_room ON public.khed3a_rooms;
CREATE TRIGGER broadcast_khed3a_room
  AFTER UPDATE OR DELETE ON public.khed3a_rooms
  FOR EACH ROW EXECUTE FUNCTION public.khed3a_emit_room_invalidation();

DROP TRIGGER IF EXISTS broadcast_khed3a_members ON public.khed3a_room_members;
CREATE TRIGGER broadcast_khed3a_members
  AFTER INSERT OR DELETE OR UPDATE ON public.khed3a_room_members
  FOR EACH ROW EXECUTE FUNCTION public.khed3a_emit_room_invalidation();

DROP TRIGGER IF EXISTS trg_khed3a_rooms_updated_at ON public.khed3a_rooms;
CREATE TRIGGER trg_khed3a_rooms_updated_at
  BEFORE UPDATE ON public.khed3a_rooms
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- RLS: members read; writes only via the RPCs above
-- ---------------------------------------------------------------------------

ALTER TABLE public.khed3a_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.khed3a_room_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS khed3a_rooms_select_member ON public.khed3a_rooms;
CREATE POLICY khed3a_rooms_select_member ON public.khed3a_rooms
  FOR SELECT TO authenticated
  USING ((host_id = (SELECT auth.uid())) OR public.khed3a_is_room_member(id, (SELECT auth.uid())));

DROP POLICY IF EXISTS khed3a_room_members_select_member ON public.khed3a_room_members;
CREATE POLICY khed3a_room_members_select_member ON public.khed3a_room_members
  FOR SELECT TO authenticated
  USING (public.khed3a_is_room_member(room_id, (SELECT auth.uid())));

REVOKE ALL ON public.khed3a_rooms FROM anon, authenticated;
REVOKE ALL ON public.khed3a_room_members FROM anon, authenticated;
GRANT SELECT ON public.khed3a_rooms TO authenticated;
GRANT SELECT ON public.khed3a_room_members TO authenticated;
GRANT ALL ON public.khed3a_rooms TO service_role;
GRANT ALL ON public.khed3a_room_members TO service_role;

-- ---------------------------------------------------------------------------
-- Realtime Authorization for private khed3a-room topics (mirror gtn)
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS khed3a_room_realtime_receive ON realtime.messages;
CREATE POLICY khed3a_room_realtime_receive ON realtime.messages
  FOR SELECT TO authenticated
  USING ((extension = ANY (ARRAY['broadcast'::text, 'presence'::text]))
         AND (SELECT public.khed3a_can_receive_room(realtime.topic())));

DROP POLICY IF EXISTS khed3a_room_realtime_presence ON realtime.messages;
CREATE POLICY khed3a_room_realtime_presence ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK ((extension = 'presence'::text)
              AND (SELECT public.khed3a_can_receive_room(realtime.topic())));

-- ---------------------------------------------------------------------------
-- Function grants (mirror gtn: authenticated only, cleanup service-only)
-- ---------------------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION public.khed3a_require_account() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_is_room_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_can_receive_room(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_validate_config(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.khed3a_initial_state(text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.khed3a_maybe_promote_host(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.khed3a_create_room(text, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_join_room(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_read_room(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_read_room_version(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_push_state(uuid, jsonb, bigint) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_submit_answer(uuid, integer, integer, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_use_lifeline(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_leave_room(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_heartbeat(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_renew_room(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.khed3a_cleanup_expired_rooms() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.khed3a_emit_room_invalidation() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.khed3a_require_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_is_room_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_can_receive_room(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_create_room(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_join_room(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_read_room(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_read_room_version(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_push_state(uuid, jsonb, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_submit_answer(uuid, integer, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_use_lifeline(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_leave_room(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_heartbeat(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_renew_room(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.khed3a_cleanup_expired_rooms() TO service_role;

-- ---------------------------------------------------------------------------
-- Expiry cleanup cron (same per-minute pattern as gtn)
-- ---------------------------------------------------------------------------

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'cleanup-inactive-khed3a-rooms',
      '* * * * *',
      'SELECT public.khed3a_cleanup_expired_rooms()'
    );
  END IF;
END
$do$;
