# khed3a-rooms (Cloudflare Worker + Durable Objects)

Hybrid realtime backend for Khed3a online rooms. Supabase keeps accounts
and data; this Worker owns live rooms (one `Khed3aRoom` Durable Object per
room code) with server-authoritative questions, timers, scoring, lifeline
and host promotion. Finished matches are written back to Supabase
(`khed3a_matches` / `khed3a_match_players`) through the service-role-only
`khed3a_cf_record_match` RPC.

## Question bank

Mickey edits `data/questions.md` and commits; Vercel redeploys and the app
serves the regenerated bank at `/api/question-bank` behind the
`KHED3A_BANK_SECRET` shared secret. The Durable Object fetches it from the
origin the player connected from, caches it by content version, and
refreshes at every game start — question edits never need a Worker
redeploy.

## Deploy

```sh
cd cloudflare/khed3a-rooms
wrangler deploy
wrangler secret put SUPABASE_SERVICE_KEY
wrangler secret put BANK_SECRET   # same value as the app's KHED3A_BANK_SECRET
wrangler secret put TURNSTILE_SECRET_KEY   # guest QR join verification
```

The web app uses this backend only when `NEXT_PUBLIC_KHED3A_TRANSPORT=cloudflare`
(default is the Supabase `khed3a_*` path, kept intact as fallback).

## Guest QR join

The host's QR and copy-link carry the same signed invite
(`/room/{CODE}?join={CODE}&invite=TOKEN`). A guest joins with name +
avatar only — no account, no sign-in redirect — behind server-side
Turnstile verification and per-IP/per-room rate limits. The invite
lives as long as the room does (no separate invite clock; token `exp`
is 24h hygiene only): guest-join validity is room alive + invite
current/not revoked + join limit (12). Host regenerate/revoke
invalidates old QRs immediately, but never kicks a guest already
inside; guest reconnect (signed guest token + seat) works while the
room is alive. Guests never become host and are filtered out of the
match write-back (no profile row). Host kick is removal only — no
room ban; a kicked player can rejoin normally.
