-- Faster host promotion: a host whose heartbeat is stale (>30s, i.e. two
-- missed 15s heartbeats) is replaced by the earliest-joined fresh member.
-- Found during two-browser verification: with the previous 90s threshold a
-- mid-game host departure froze the room for ~90s before promotion.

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

  IF v_host_seen IS NOT NULL AND v_host_seen >= now() - interval '30 seconds' THEN
    RETURN v_room.host_id;
  END IF;

  SELECT user_id INTO v_candidate
  FROM public.khed3a_room_members
  WHERE room_id = p_room_id
    AND user_id <> v_room.host_id
    AND last_seen_at >= now() - interval '30 seconds'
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
