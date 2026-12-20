# Khed3a backend (Supabase)

Khed3a online play runs on the shared **"m1ckey real time gaming"** Supabase
project (`tggilftggqetcxiadxwd`), the same project as Guess the Number, so one
account (email/password or Google) works across all of Mickey's games.

## Migrations

`migrations/` holds the SQL that defines Khed3a's backend objects, all under
the `khed3a_` prefix (tables `khed3a_rooms` / `khed3a_room_members`, RPCs
`khed3a_*`, private Broadcast topics `khed3a-room:{room_id}:{epoch}`).

They are applied with the Supabase Management API query endpoint
(`POST /v1/projects/{ref}/database/query`). The SQL is written to be
re-runnable (`CREATE OR REPLACE`, `DROP POLICY IF EXISTS`, …) so re-applying
a file after a partial failure is safe. Never edit an applied migration in
place — add a new timestamped file instead.

## Design summary

- **Account required for online play.** Anonymous sign-in is disabled
  project-wide; every RPC rejects anonymous/unauthenticated callers.
  Offline modes (`/solo`, `/local`) need no account.
- **Host-authoritative state, server-recorded answers.** The room's
  `RoomState` snapshot lives in `khed3a_rooms.state`. Only the host writes it
  (`khed3a_push_state`, optimistic-concurrency checked). Guests record
  answers through `khed3a_submit_answer`, which keys the answer by
  `auth.uid()` — a guest cannot forge another player's answer — and the host
  client scores pending answers and folds them in. `khed3a_push_state`
  merges server-side so a racing answer is never lost.
- **Realtime invalidation, not state streaming.** Triggers broadcast
  `{version, phase}` on the private topic `khed3a-room:{room_id}:{epoch}`;
  clients refetch via `khed3a_read_room` when the version moves. Membership
  or host changes bump the epoch and announce on the old topic so clients
  resubscribe. Clients also poll `khed3a_read_room_version` as a safety net.
- **Presence via heartbeat.** Members heartbeat every ~15s
  (`khed3a_heartbeat`); a host stale for >90s is replaced by the
  earliest-joined fresh member, and an explicit host leave promotes
  immediately. Rooms expire after 3h without host activity and are deleted
  by a per-minute `pg_cron` job (`cleanup-inactive-khed3a-rooms`).
- **RLS:** members can `SELECT` their rooms/members; all writes go through
  the SECURITY DEFINER RPCs. Realtime Authorization policies on
  `realtime.messages` restrict private-topic delivery to current members at
  the current epoch.

Auth note: Supabase Auth captcha (Turnstile) is enabled project-wide, so
email/password sign-in and sign-up need a captcha token. The Khed3a auth
pages render the shared M1ckey Games Turnstile widget
(`NEXT_PUBLIC_TURNSTILE_SITE_KEY`); its hostname allow-list must include
every Khed3a hostname that serves auth (production domain, and preview
branch-alias hosts when testing previews). Google sign-in is not
captcha-gated.

Known follow-ups: server-authoritative scoring (move `correctIndex` out of
the client bundle), and retiring the project's Realtime Presence feature
once no client needs it.
