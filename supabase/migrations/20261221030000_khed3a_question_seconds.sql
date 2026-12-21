-- Khed3a: host-configurable question time (questionSeconds).
--
-- Additive and backward-compatible:
--   * khed3a_validate_config now accepts questionSeconds in {10, 15, 20, 30}
--     (anything else, including a missing key from older clients, becomes 15)
--     and returns it as part of the normalized config.
--   * khed3a_submit_answer clamps the recorded elapsed time to the room's
--     configured question duration (state settings first, then the config
--     column; default 15000 ms) instead of a hardcoded 15000 ms.
-- Older clients that never send questionSeconds keep the 15-second behavior.

CREATE OR REPLACE FUNCTION public.khed3a_validate_config(p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_rounds int;
  v_category text;
  v_seconds int;
BEGIN
  v_rounds := coalesce((p_config ->> 'totalRounds')::int, 5);
  IF v_rounds NOT IN (5, 10, 15) THEN
    v_rounds := 5;
  END IF;
  v_category := coalesce(p_config ->> 'category', 'all');
  IF v_category NOT IN ('all', 'logic', 'pattern', 'detective', 'emoji') THEN
    v_category := 'all';
  END IF;
  v_seconds := CASE
    WHEN (p_config ->> 'questionSeconds') ~ '^-?[0-9]+$'
      THEN (p_config ->> 'questionSeconds')::int
  END;
  IF v_seconds IS NULL OR v_seconds NOT IN (10, 15, 20, 30) THEN
    v_seconds := 15;
  END IF;
  RETURN jsonb_build_object(
    'totalRounds', v_rounds,
    'category', v_category,
    'questionSeconds', v_seconds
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
  v_duration_ms int;
  v_seconds_text text;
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

  -- Clamp to the room's configured question duration (default 15s).
  v_seconds_text := coalesce(
    v_room.state -> 'settings' ->> 'questionSeconds',
    v_room.config ->> 'questionSeconds'
  );
  v_duration_ms := CASE
    WHEN v_seconds_text ~ '^-?[0-9]+$' THEN v_seconds_text::int * 1000
  END;
  IF v_duration_ms IS NULL OR v_duration_ms NOT IN (10000, 15000, 20000, 30000) THEN
    v_duration_ms := 15000;
  END IF;

  v_elapsed := least(v_duration_ms, greatest(0, coalesce(p_elapsed_ms, 0)));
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
