-- Fix: khed3a_push_state must not union lifelineUsedBy across games.
--
-- The original merge unioned lifelineUsedBy unconditionally, so a host's
-- fresh-game push (lifelineUsedBy: []) never cleared the previous game's
-- lifeline records and the lifeline RPC kept returning
-- 'Lifeline already used' in game 2+ of the same room.
--
-- The union now applies only within the same game: DB phase and pushed
-- phase are both in-game (playing/reveal, or leaderboard for the final
-- fold-in) and the riddle set is unchanged. Starting a game (DB phase
-- lobby/leaderboard -> playing) or returning to the lobby takes the pushed
-- lifelineUsedBy as-is.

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
  v_db_phase text;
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
  v_db_phase := v_room.state ->> 'phase';

  -- Server truth wins for identity fields.
  v_state := jsonb_set(v_state, '{hostId}', to_jsonb(v_room.host_id::text));
  v_state := jsonb_set(v_state, '{roomCode}', to_jsonb(v_room.code));

  -- playerNames: keep names merged server-side (e.g. a fresh join) under the
  -- host's copy.
  v_state := jsonb_set(
    v_state, '{playerNames}',
    coalesce(v_room.state -> 'playerNames', '{}'::jsonb) || coalesce(v_state -> 'playerNames', '{}'::jsonb)
  );

  -- lifelineUsedBy is append-only WITHIN a game: union both sides only when
  -- the DB and the push describe the same game (same riddle set, both
  -- in-game phases). A new game or a return to the lobby resets it.
  IF v_db_phase IN ('playing', 'reveal')
     AND v_phase IN ('playing', 'reveal', 'leaderboard')
     AND coalesce(v_state -> 'riddleIds', '[]'::jsonb) = coalesce(v_room.state -> 'riddleIds', '[]'::jsonb) THEN
    SELECT coalesce(jsonb_agg(DISTINCT x), '[]'::jsonb) INTO v_merged_lifeline
    FROM (
      SELECT jsonb_array_elements_text(coalesce(v_room.state -> 'lifelineUsedBy', '[]'::jsonb)) AS x
      UNION
      SELECT jsonb_array_elements_text(coalesce(v_state -> 'lifelineUsedBy', '[]'::jsonb)) AS x
    ) s;
    v_state := jsonb_set(v_state, '{lifelineUsedBy}', v_merged_lifeline);
  END IF;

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
