// Khed3a — hybrid realtime backend (Cloudflare Workers + Durable Objects).
//
// Supabase stays the account/data layer: the Worker verifies Supabase JWTs
// against the project JWKS and checks the unified profile before a player
// may enter a room. Each room is one Khed3aRoom Durable Object
// (SQLite-backed, hibernatable WebSockets) that owns the authoritative
// match state, draws questions server-side, times answers on the server
// clock, computes scores, and enforces the once-per-game lifeline. The
// correct answer and explanation never leave the DO before the reveal;
// snapshots are personalized so a player only ever sees their own selected
// answer before the reveal (everyone's answers become visible at reveal,
// matching the old room state).
//
// Gameplay semantics mirror the khed3a_* RPCs and the old host-driven
// client: 6-char codes from the khed3a alphabet, up to 6 players, host-only
// lobby settings (5/10/15 rounds, category toggles, 10/15/20/30s questions with the
// same validate-config fallbacks), shuffled draw without repeats, hard
// questions excluded from 10s games when at least 15 easy ones remain in
// the pool, 500 base + up to 500 speed points, early reveal 350ms after
// every online player answered, 4s reveal, host play-again back to the
// lobby, late joins allowed mid-game, explicit leave promotes the next
// player immediately, a vanished host is promoted after a ~3s reconnect
// grace (feels like the old ~4s tab-close promotion), 3-hour room expiry
// renewed by host activity.
//
// Question bank: Mickey edits data/questions.md, commits, and Vercel
// redeploys. The deployed app serves the generated bank at
// /api/question-bank behind a shared secret; the DO fetches it from the
// origin the client connected from, caches it by content version, and
// refreshes at every game start. If the fetch fails it falls back to the
// last good cached bank for up to 6 hours (flagged bankStale in snapshots)
// and refuses to start a game beyond that. No Worker redeploy is ever
// needed for a question edit.
//
// On match completion the DO records the result into Supabase through the
// service-role-only khed3a_cf_record_match RPC (khed3a_matches +
// khed3a_match_players), idempotently by match id.

const PROTOCOL_VERSION = 1
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // khed3a alphabet: no 0/1/I/O
const ROOM_CODE_RE = /^[A-Z2-9]{6}$/
const MAX_PLAYERS = 6
const ROOM_TTL_MS = 3 * 60 * 60 * 1000
const TOMBSTONE_MS = 60 * 60 * 1000
const AUTH_DEADLINE_MS = 10000
const MAX_MSGS_PER_MIN = 240
const CHAT_MAX_LENGTH = 300
const CHAT_MIN_INTERVAL_MS = 700
const WRITEBACK_MAX_TRIES = 12
const REVEAL_DURATION_MS = 4000
const EARLY_REVEAL_MS = 350
const HOST_PROMOTION_GRACE_MS = 3000
const BANK_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const QUESTION_TIME_OPTIONS = [10, 15, 20, 30]
const ROUND_OPTIONS = [5, 10, 15]
const FALLBACK_CATEGORIES = ['all', 'logic', 'pattern', 'detective', 'emoji']
// Guest QR join: the host's QR carries a signed invite; a guest joins with
// name + avatar only (no account), behind Turnstile + rate limits. The
// invite lives as long as the room does — there is no separate invite
// clock. Token payloads carry a generous 24h exp purely as hygiene;
// guest-join validity is room alive + invite current/not revoked +
// join limit. Expiry/revoke never kicks a guest already inside, and
// guest reconnect (guestToken + seat) works while the room is alive.
const INVITE_MAX_JOINS = 12
const INVITE_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
const GUEST_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
const GUEST_SEAT_CLAIM_MS = 2 * 60 * 1000
const GUEST_JOIN_WINDOW_MS = 10 * 60 * 1000
const GUEST_JOIN_MAX_ATTEMPTS = 10
// Code-only guest join (no signed invite): stricter, because the room
// code alone is guessable. Every attempt counts — wrong codes too —
// per IP and per device, then a cooldown until the window slides.
const CODE_ONLY_MAX_ATTEMPTS = 5
const CODE_ONLY_WINDOW_MS = 10 * 60 * 1000
const GUEST_AVATAR_SEEDS = new Set([
  'portrait-1', 'portrait-2', 'portrait-3', 'portrait-4', 'portrait-5', 'portrait-6',
  'cobalt', 'violet', 'lime', 'amber',
])

// ---------------------------------------------------------------- utilities

function randomInt(max) {
  if (!Number.isInteger(max) || max <= 0) throw new Error('randomInt: max must be a positive integer')
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / max) * max
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return buf[0] % max
}

function shuffle(items) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// No repeats within a room session (Mickey: a repeated question is
// answered instantly and feels unfair). playedIds is a temporary
// room-scoped log, oldest first; priority is never-played, then
// oldest-played, with last match's questions as the last resort.
function drawSessionRiddles(pool, count, playedIds, lastDrawnIds) {
  const want = Math.max(0, Math.min(count, pool.length))
  const playedSet = new Set(playedIds)
  const lastSet = new Set(lastDrawnIds)
  const byId = new Map(pool.map((r) => [r.id, r]))
  const fresh = shuffle(pool.filter((r) => !playedSet.has(r.id)))
  const playedInPool = playedIds.filter(
    (id, index) => byId.has(id) && playedIds.indexOf(id) === index
  )
  const olderFirst = playedInPool.filter((id) => !lastSet.has(id)).map((id) => byId.get(id))
  const lastMatch = playedInPool.filter((id) => lastSet.has(id)).map((id) => byId.get(id))
  const drawn = shuffle([...fresh, ...olderFirst, ...lastMatch].slice(0, want))
  const drawnIds = drawn.map((r) => r.id)
  const drawnSet = new Set(drawnIds)
  return {
    drawn,
    playedIds: [...playedIds.filter((id) => !drawnSet.has(id)), ...drawnIds].slice(-2000),
  }
}

// Port of public.khed3a_validate_config (20261221030000): invalid values
// fall back instead of erroring. Categories are validated against the
// fetched bank when available so a category Mickey adds in questions.md
// works without a Worker redeploy; before any bank fetch the four shipped
// categories are accepted.
function validateConfig(raw, bankCategoryIds) {
  const p = raw && typeof raw === 'object' ? raw : {}
  let totalRounds = Number(p.totalRounds)
  if (!ROUND_OPTIONS.includes(totalRounds)) totalRounds = 5
  const allowedIds = bankCategoryIds?.length ? bankCategoryIds : FALLBACK_CATEGORIES.slice(1)
  // Category toggles: categories[] is the switched-on set (at least one).
  // Legacy clients send a single category ('all' or one id) instead.
  // categoriesAll remembers "everything on" so a category Mickey adds to
  // the bank later joins an all-on room when the config is re-validated.
  let categories
  if (p.categoriesAll === true) {
    categories = [...allowedIds]
  } else if (Array.isArray(p.categories)) {
    categories = allowedIds.filter((id) => p.categories.includes(id))
  } else if (typeof p.category === 'string' && allowedIds.includes(p.category)) {
    categories = [p.category]
  } else {
    categories = [...allowedIds]
  }
  if (!categories.length) categories = [...allowedIds]
  const categoriesAll = categories.length === allowedIds.length
  // Legacy single value for older clients: one category, otherwise 'all'.
  const category = categories.length === 1 ? categories[0] : 'all'
  let questionSeconds = Number(p.questionSeconds)
  if (!QUESTION_TIME_OPTIONS.includes(questionSeconds)) questionSeconds = 15
  return { totalRounds, categories, categoriesAll, category, questionSeconds }
}

// Port of lib/game.ts calculatePoints.
function calculatePoints(isCorrect, elapsedMs, durationMs) {
  if (!isCorrect) return 0
  const duration = durationMs > 0 ? durationMs : 15000
  const clamped = Math.max(0, Math.min(duration, elapsedMs))
  return Math.round(500 + 500 * (1 - clamped / duration))
}

// Port of lib/game.ts pickTwoWrongOptionIndices (same seed, same result).
function pickTwoWrongOptionIndices(riddle, seed) {
  const wrongIndices = riddle.options.map((_, idx) => idx).filter((idx) => idx !== riddle.correctIndex)
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  const ordered = [...wrongIndices]
  for (let i = ordered.length - 1; i > 0; i--) {
    hash = (hash * 1664525 + 1013904223) >>> 0
    const j = hash % (i + 1)
    ;[ordered[i], ordered[j]] = [ordered[j], ordered[i]]
  }
  return ordered.slice(0, 2)
}

function cleanDisplayName(raw, fallback) {
  const name = typeof raw === 'string' ? raw.trim() : ''
  return (name || fallback || 'لاعب').slice(0, 20)
}

// ------------------------------------------------------------ guest join

// Reserved names are role impersonation only (Mickey's call): players may
// call themselves mickey / M1ckey / ميكي, but not admin/host/etc.
const GUEST_RESERVED_NAME_BLOCKLIST = [
  'admin', 'administrator', 'host', 'system', 'support', 'moderator',
]
const GUEST_RESERVED_NAME_BLOCKLIST_AR = [
  'ادمن', 'أدمن', 'الادمن', 'الأدمن', 'مسؤول', 'المسؤول',
  'هوست', 'الهوست', 'مضيف', 'المضيف',
  'سيستم', 'نظام', 'النظام',
  'دعم', 'الدعم',
  'مشرف', 'المشرف',
]
const GUEST_NAME_PROFANITY_BLOCKLIST = [
  'fuck', 'shit', 'bitch', 'porn', 'sex', 'كس', 'طيز', 'شرموط', 'قحبة',
  'منيوك', 'عرص', 'خول', 'نيك',
]

function isReservedGuestName(name) {
  const folded = name.toLowerCase().replace(/[\s._-]+/g, '')
  if (GUEST_RESERVED_NAME_BLOCKLIST.some((word) => folded === word)) return true
  // Token match (admin, admin123) so ordinary names like "ghost" pass.
  const tokens = name.toLowerCase().split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean)
  return tokens.some((token) =>
    GUEST_RESERVED_NAME_BLOCKLIST.some(
      (word) => token === word || new RegExp(`^${word}\\d+$`).test(token),
    ) || GUEST_RESERVED_NAME_BLOCKLIST_AR.includes(token),
  )
}

/** Guest name: 2–20 visible chars, no control/bidi tricks, small blocklist. */
function sanitizeGuestName(raw) {
  if (typeof raw !== 'string') return { error: 'name-invalid' }
  const name = raw
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (name.length < 2 || name.length > 20) return { error: 'name-invalid' }
  const folded = name.toLowerCase().replace(/[\s._-]+/g, '')
  if (
    isReservedGuestName(name) ||
    GUEST_NAME_PROFANITY_BLOCKLIST.some((word) => folded.includes(word.replace(/[\s._-]+/g, '')))
  ) {
    return { error: 'name-blocked' }
  }
  return { name }
}

function bytesToB64url(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function guestSigningKey(env) {
  const material = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`m1ckey-guest-invite-v1:${env.SUPABASE_SERVICE_KEY || ''}`),
  )
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

/** Signed token: base64url(JSON payload) + '.' + base64url(HMAC-SHA256). */
async function signGuestPayload(env, payload) {
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(payload)))
  const key = await guestSigningKey(env)
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return `${body}.${bytesToB64url(new Uint8Array(sig))}`
}

async function verifyGuestPayload(env, token) {
  try {
    if (typeof token !== 'string' || token.length > 2048) return null
    const [body, sig, extra] = token.split('.')
    if (!body || !sig || extra) return null
    const key = await guestSigningKey(env)
    const ok = await crypto.subtle.verify(
      'HMAC', key, b64urlToBytes(sig), new TextEncoder().encode(body),
    )
    if (!ok) return null
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(body)))
    if (!payload || payload.v !== 1) return null
    // exp is token hygiene only (24h); room/invite state governs validity.
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null
    return payload
  } catch {
    return null
  }
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value || '')))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Server-side Turnstile check. Fails closed when the secret is missing. */
async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY || typeof token !== 'string' || !token) return false
  try {
    const form = new FormData()
    form.set('secret', env.TURNSTILE_SECRET_KEY)
    form.set('response', token)
    if (ip) form.set('remoteip', ip)
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    })
    if (!res.ok) return false
    const data = await res.json()
    return data?.success === true
  } catch {
    return false
  }
}

// Edge counter for code-only guest joins (per isolate; the room object
// enforces the same cap per room as a second layer).
const codeOnlyAttempts = new Map()
function codeOnlyRateLimited(key) {
  const now = Date.now()
  const hits = (codeOnlyAttempts.get(key) || []).filter(
    (t) => now - t < CODE_ONLY_WINDOW_MS,
  )
  hits.push(now)
  codeOnlyAttempts.set(key, hits)
  if (codeOnlyAttempts.size > 5000) codeOnlyAttempts.clear()
  return hits.length > CODE_ONLY_MAX_ATTEMPTS
}

function allowedBankOrigin(origin) {
  if (typeof origin !== 'string') return null
  let url
  try { url = new URL(origin) } catch { return null }
  const host = url.hostname
  if (
    host === 'khed3a-by-m1ckey.vercel.app' ||
    /^khed3a-by-m1ckey(-git)?-[a-z0-9-]+-mickeytech12321s-projects\.vercel\.app$/.test(host) ||
    host === 'localhost' || host === '127.0.0.1'
  ) return url.origin
  return null
}

// ---------------------------------------------------------------- JWT auth

let jwksCache = { keys: null, fetchedAt: 0 }

async function getJwks(env) {
  const now = Date.now()
  if (jwksCache.keys && now - jwksCache.fetchedAt < 60 * 60 * 1000) return jwksCache.keys
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`)
  if (!res.ok) throw new Error('jwks fetch failed')
  const data = await res.json()
  jwksCache = { keys: data.keys || [], fetchedAt: now }
  return jwksCache.keys
}

function b64urlToBytes(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

/** Verify a Supabase access token. Returns claims or null. */
async function verifySupabaseJwt(env, token) {
  try {
    if (typeof token !== 'string' || token.length > 8192) return null
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])))
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])))
    const keys = await getJwks(env)
    const jwk = keys.find((k) => k.kid === header.kid) || (keys.length === 1 ? keys[0] : null)
    if (!jwk) return null
    let key
    let algo
    if (jwk.kty === 'EC') {
      algo = { name: 'ECDSA', namedCurve: jwk.crv || 'P-256' }
      key = await crypto.subtle.importKey('jwk', jwk, algo, false, ['verify'])
      algo = { name: 'ECDSA', hash: 'SHA-256' }
    } else if (jwk.kty === 'RSA') {
      algo = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
      key = await crypto.subtle.importKey('jwk', jwk, algo, false, ['verify'])
    } else return null
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    const ok = await crypto.subtle.verify(algo, key, b64urlToBytes(parts[2]), signed)
    if (!ok) return null
    const now = Math.floor(Date.now() / 1000)
    if (typeof claims.exp !== 'number' || claims.exp <= now) return null
    if (claims.iss !== `${env.SUPABASE_URL}/auth/v1`) return null
    if (claims.aud !== 'authenticated') return null
    if (typeof claims.sub !== 'string' || !claims.sub) return null
    if (claims.is_anonymous === true || claims.role === 'anon') return null
    return claims
  } catch {
    return null
  }
}

/** The unified account must have a profile row (same gate as khed3a_require_account). */
async function fetchProfile(env, userId) {
  try {
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=id,display_name,username,avatar_seed`,
      { headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` } },
    )
    if (!res.ok) return null
    const rows = await res.json()
    return Array.isArray(rows) && rows.length ? rows[0] : null
  } catch {
    return null
  }
}

// ------------------------------------------------------------------- CORS

function corsOrigin(request) {
  const origin = request.headers.get('Origin') || ''
  if (
    origin === 'https://khed3a-by-m1ckey.vercel.app' ||
    /^https:\/\/khed3a-by-m1ckey(-git)?-[a-z0-9-]+-mickeytech12321s-projects\.vercel\.app$/.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  ) return origin
  return null
}

function corsHeaders(request) {
  const origin = corsOrigin(request)
  if (!origin) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function jsonResponse(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(request) },
  })
}

// Best-effort per-user room-creation throttle (in-memory; DO join rules are
// the real gate for gameplay abuse).
const createHits = new Map()
function createRateLimited(userId) {
  const now = Date.now()
  const hits = (createHits.get(userId) || []).filter((t) => now - t < 60000)
  hits.push(now)
  createHits.set(userId, hits)
  if (createHits.size > 5000) createHits.clear()
  return hits.length > 10
}

// ------------------------------------------------------------------ Worker

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) })

    if (url.pathname === '/health') return jsonResponse(request, { ok: true, protocolVersion: PROTOCOL_VERSION })

    if (url.pathname === '/rooms' && request.method === 'POST') {
      const auth = request.headers.get('Authorization') || ''
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
      const claims = await verifySupabaseJwt(env, token)
      if (!claims) return jsonResponse(request, { error: 'Account required' }, 401)
      const profile = await fetchProfile(env, claims.sub)
      if (!profile) return jsonResponse(request, { error: 'Account profile missing' }, 403)
      if (createRateLimited(claims.sub)) return jsonResponse(request, { error: 'Too many rooms created; wait a moment' }, 429)
      let body = {}
      try { body = await request.json() } catch { /* empty body */ }
      const displayName = cleanDisplayName(body.displayName, profile.display_name || profile.username)
      const config = validateConfig(body.config, null)
      const bankOrigin = allowedBankOrigin(body.bankOrigin)
      for (let attempt = 0; attempt < 20; attempt++) {
        const code = Array.from({ length: 6 }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('')
        const stub = env.KHED3A_ROOMS.get(env.KHED3A_ROOMS.idFromName(`khed3a:${code}`))
        const res = await stub.fetch('https://do/init', {
          method: 'POST',
          body: JSON.stringify({
            code,
            hostId: claims.sub,
            displayName,
            avatarSeed: profile.avatar_seed || '',
            config,
            bankOrigin,
          }),
        })
        if (res.status === 201) return jsonResponse(request, { roomId: code, code, status: 'lobby', config }, 201)
        if (res.status !== 409) return jsonResponse(request, { error: 'Failed to generate unique room code' }, 500)
      }
      return jsonResponse(request, { error: 'Failed to generate unique room code' }, 500)
    }

    const metaMatch = url.pathname.match(/^\/rooms\/([A-Za-z2-9]{6})\/meta$/)
    if (metaMatch && request.method === 'GET') {
      const auth = request.headers.get('Authorization') || ''
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
      const claims = await verifySupabaseJwt(env, token)
      if (!claims) return jsonResponse(request, { error: 'Account required' }, 401)
      const code = metaMatch[1].toUpperCase()
      const stub = env.KHED3A_ROOMS.get(env.KHED3A_ROOMS.idFromName(`khed3a:${code}`))
      const res = await stub.fetch(`https://do/meta?userId=${encodeURIComponent(claims.sub)}`)
      const data = await res.json()
      return jsonResponse(request, data, res.status)
    }

    const inviteMatch = url.pathname.match(/^\/rooms\/([A-Za-z2-9]{6})\/invite(\/revoke)?$/)
    if (inviteMatch && request.method === 'POST') {
      const auth = request.headers.get('Authorization') || ''
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
      const claims = await verifySupabaseJwt(env, token)
      if (!claims) return jsonResponse(request, { error: 'unauthorized' }, 401)
      const code = inviteMatch[1].toUpperCase()
      let body = {}
      try { body = await request.json() } catch { /* empty body */ }
      const stub = env.KHED3A_ROOMS.get(env.KHED3A_ROOMS.idFromName(`khed3a:${code}`))
      const res = await stub.fetch('https://do/invite', {
        method: 'POST',
        body: JSON.stringify({
          userId: claims.sub,
          action: inviteMatch[2] ? 'revoke' : 'create',
          regenerate: body.regenerate === true,
        }),
      })
      const data = await res.json().catch(() => ({ error: 'room-not-found' }))
      return jsonResponse(request, data, res.status)
    }

    const guestJoinMatch = url.pathname.match(/^\/rooms\/([A-Za-z2-9]{6})\/guest-join$/)
    if (guestJoinMatch && request.method === 'POST') {
      const code = guestJoinMatch[1].toUpperCase()
      let body = {}
      try { body = await request.json() } catch { /* invalid body */ }
      const ip = request.headers.get('CF-Connecting-IP') || ''
      const codeOnly = !(typeof body.invite === 'string' && body.invite)
      if (codeOnly) {
        // No signed invite: count every attempt (wrong code included)
        // per IP + device at the edge, since wrong codes land on
        // different room objects and cannot share a counter there.
        const ipHash = ip ? await sha256Hex(`ip:${ip}`) : ''
        const deviceHash = body.deviceId
          ? await sha256Hex(`device:${String(body.deviceId).slice(0, 128)}`)
          : ''
        if (
          (ipHash && codeOnlyRateLimited(`ip:${ipHash}`)) ||
          (deviceHash && codeOnlyRateLimited(`device:${deviceHash}`)) ||
          (!ipHash && !deviceHash)
        ) {
          return jsonResponse(request, { error: 'rate-limited' }, 429)
        }
        // Turnstile first, fail-closed, before any room lookup, so a
        // bot cannot probe which codes exist. Verified here because
        // the token is single-use; the room object trusts this flag
        // (it is only reachable through this worker).
        if (!(await verifyTurnstile(env, body.turnstileToken, ip))) {
          return jsonResponse(request, { error: 'captcha-failed' }, 403)
        }
        body = { ...body, invite: undefined, codeOnly: true, captchaVerified: true }
      }
      const stub = env.KHED3A_ROOMS.get(env.KHED3A_ROOMS.idFromName(`khed3a:${code}`))
      const res = await stub.fetch('https://do/guest-join', {
        method: 'POST',
        headers: { 'x-client-ip': ip },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({ error: 'room-not-found' }))
      // Code-only errors stay generic: never reveal whether the room
      // exists, expired, closed, or is full.
      if (
        codeOnly &&
        ['room-not-found', 'room-expired', 'room-closed', 'room-full'].includes(data.error)
      ) {
        return jsonResponse(request, { error: 'room-unavailable' }, 403)
      }
      return jsonResponse(request, data, res.status)
    }

    const wsMatch = url.pathname.match(/^\/rooms\/([A-Za-z2-9]{6})\/ws$/)
    if (wsMatch) {
      const code = wsMatch[1].toUpperCase()
      if (!ROOM_CODE_RE.test(code)) return jsonResponse(request, { error: 'Room not found' }, 404)
      const stub = env.KHED3A_ROOMS.get(env.KHED3A_ROOMS.idFromName(`khed3a:${code}`))
      return stub.fetch(request)
    }

    return jsonResponse(request, { error: 'not-found' }, 404)
  },
}

// ------------------------------------------------------------ Durable Object

export class Khed3aRoom {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.state = null
  }

  async load() {
    if (!this.state) this.state = (await this.ctx.storage.get('room')) || null
    return this.state
  }

  async save() {
    await this.ctx.storage.put('room', this.state)
  }

  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/init' && request.method === 'POST') {
      const existing = await this.load()
      if (existing && !['closed', 'expired'].includes(existing.status)) {
        return new Response('exists', { status: 409 })
      }
      const body = await request.json()
      const now = Date.now()
      this.state = {
        code: body.code,
        hostId: body.hostId,
        status: 'lobby',
        config: body.config,
        bankOrigin: body.bankOrigin || null,
        bank: null, // {version, categories, riddles, fetchedAt}
        bankStale: false,
        createdAt: now,
        expiresAt: now + ROOM_TTL_MS,
        closedAt: null,
        hostDisconnectedAt: null,
        members: {
          [body.hostId]: {
            role: 'host',
            displayName: body.displayName || 'لاعب',
            avatarSeed: body.avatarSeed || '',
            joinedAt: now,
          },
        },
        scores: {},
        playerNames: { [body.hostId]: body.displayName || 'لاعب' },
        lifelineUsedBy: [],
        // Temporary in-session log: questions already played in this room,
        // so play-again matches never repeat them. Dies with the room.
        playedRiddleIds: [],
        lastMatchRiddleIds: [],
        lifelineRoundBy: {}, // userId -> roundIndex where the lifeline was spent
        match: null,
        invite: null, // {iid, exp, maxJoins, joinsUsed, revoked}
        bans: { ids: [], ips: [], devices: [] },
        guestIds: [], // every guest seat ever issued (write-back filter)
        version: 0,
        updatedAt: now,
      }
      await this.save()
      await this.scheduleAlarm()
      // Warm the bank cache so lobby config validation knows real categories.
      this.ctx.waitUntil(this.refreshBank().then(() => this.publish()).catch(() => {}))
      return Response.json({ ok: true }, { status: 201 })
    }

    if (url.pathname === '/meta') {
      const s = await this.load()
      if (!s || s.status === 'closed') return Response.json({ exists: false, error: 'Room not found' }, { status: 404 })
      const userId = url.searchParams.get('userId') || ''
      const memberCount = Object.keys(s.members).length
      const isMember = Boolean(s.members[userId])
      if (s.status === 'expired' || s.expiresAt <= Date.now()) {
        return Response.json({ exists: true, error: 'Room invitation has expired', status: 'expired', memberCount, isMember }, { status: 410 })
      }
      if (!isMember && memberCount >= MAX_PLAYERS) {
        return Response.json({ exists: true, error: 'Room is full', status: s.status, memberCount, isMember }, { status: 409 })
      }
      return Response.json({
        exists: true,
        code: s.code,
        status: s.status,
        memberCount,
        isMember,
        isHost: s.hostId === userId,
        config: s.config,
        bankVersion: s.bank?.version || null,
      })
    }

    if (url.pathname === '/invite' && request.method === 'POST') {
      return this.handleInviteRequest(request)
    }

    if (url.pathname === '/guest-join' && request.method === 'POST') {
      return this.handleGuestJoinRequest(request)
    }

    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair)
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment({
        userId: null,
        connectedAt: Date.now(),
        msgWindow: [],
        ip: request.headers.get('CF-Connecting-IP') || '',
      })
      await this.scheduleAlarm()
      return new Response(null, { status: 101, webSocket: client })
    }

    return new Response('not found', { status: 404 })
  }

  // ---------------------------------------------------------- guest join

  /** Rooms created before guest join lack these fields. */
  ensureGuestState() {
    const s = this.state
    if (!s) return
    if (!('invite' in s)) s.invite = null
    if (!s.bans) s.bans = { ids: [], ips: [], devices: [] }
    if (!Array.isArray(s.guestIds)) s.guestIds = []
  }

  guestJoinRateLimited(key, maxAttempts = GUEST_JOIN_MAX_ATTEMPTS) {
    const now = Date.now()
    if (!this.guestAttempts) this.guestAttempts = new Map()
    const hits = (this.guestAttempts.get(key) || []).filter((t) => now - t < GUEST_JOIN_WINDOW_MS)
    hits.push(now)
    this.guestAttempts.set(key, hits)
    if (this.guestAttempts.size > 5000) this.guestAttempts.clear()
    return hits.length > maxAttempts
  }

  /** Free guest seats whose owner never connected within the claim window. */
  pruneStaleGuestSeats() {
    const s = this.state
    const online = this.onlineUserIds()
    const now = Date.now()
    for (const [id, member] of Object.entries(s.members)) {
      if (
        member.isGuest &&
        member.guestClaimAt &&
        now - member.guestClaimAt > GUEST_SEAT_CLAIM_MS &&
        !online.has(id)
      ) {
        delete s.members[id]
        delete s.playerNames[id]
        if (!s.match?.answers?.[id]) delete s.scores[id]
      }
    }
  }

  async handleInviteRequest(request) {
    const s = await this.load()
    if (!s || s.status === 'closed') return Response.json({ error: 'room-not-found' }, { status: 404 })
    this.ensureGuestState()
    if (s.status === 'expired' || s.expiresAt <= Date.now()) {
      return Response.json({ error: 'room-expired' }, { status: 410 })
    }
    const body = await request.json().catch(() => ({}))
    if (s.hostId !== body.userId) return Response.json({ error: 'host-only' }, { status: 403 })
    if (body.action === 'revoke') {
      if (s.invite) s.invite.revoked = true
      await this.save()
      return Response.json({ ok: true, revoked: true })
    }
    // Reuse the current invite unless regenerating, so reopening the
    // lobby (or a promoted host) shows the same QR. Regenerate/revoke
    // invalidates every previously shared QR immediately.
    if (!s.invite || s.invite.revoked || body.regenerate === true) {
      s.invite = {
        iid: crypto.randomUUID(),
        exp: Date.now() + INVITE_TOKEN_TTL_MS,
        maxJoins: INVITE_MAX_JOINS,
        joinsUsed: 0,
        revoked: false,
      }
      await this.save()
    }
    const invite = await signGuestPayload(this.env, {
      v: 1,
      code: s.code,
      iid: s.invite.iid,
      exp: Math.floor(s.invite.exp / 1000),
    })
    return Response.json({
      invite,
      expiresAt: s.invite.exp,
      roomExpiresAt: s.expiresAt,
      maxJoins: s.invite.maxJoins,
      joinsUsed: s.invite.joinsUsed,
    })
  }

  async handleGuestJoinRequest(request) {
    const body = await request.json().catch(() => ({}))
    // Code-only join (typed room code, no signed invite): set only by
    // the worker edge after Turnstile + strict attempt limits. Errors
    // stay generic so room existence/state never leaks.
    const codeOnly = body.codeOnly === true
    const s = await this.load()
    if (!s || s.status === 'closed') {
      return codeOnly
        ? Response.json({ error: 'room-unavailable' }, { status: 403 })
        : Response.json({ error: 'room-not-found' }, { status: 404 })
    }
    this.ensureGuestState()
    const ip = request.headers.get('x-client-ip') || ''
    const ipHash = ip ? await sha256Hex(`ip:${ip}`) : ''
    const deviceHash = body.deviceId
      ? await sha256Hex(`device:${String(body.deviceId).slice(0, 128)}`)
      : ''
    if (
      this.guestJoinRateLimited(`room:${s.code}`) ||
      (ipHash && this.guestJoinRateLimited(`ip:${ipHash}`)) ||
      (codeOnly &&
        ((ipHash &&
          this.guestJoinRateLimited(`code-ip:${ipHash}`, CODE_ONLY_MAX_ATTEMPTS)) ||
          (deviceHash &&
            this.guestJoinRateLimited(`code-device:${deviceHash}`, CODE_ONLY_MAX_ATTEMPTS))))
    ) {
      return Response.json({ error: 'rate-limited' }, { status: 429 })
    }
    if (s.status === 'expired' || s.expiresAt <= Date.now()) {
      return codeOnly
        ? Response.json({ error: 'room-unavailable' }, { status: 403 })
        : Response.json({ error: 'room-expired' }, { status: 410 })
    }
    if (!codeOnly) {
      // Invite validity = room alive (checked above) + current iid +
      // not revoked + joins left. No separate invite clock: the token
      // exp is 24h hygiene only, so an active room's QR keeps working.
      const invitePayload = await verifyGuestPayload(this.env, body.invite)
      if (!invitePayload || invitePayload.code !== s.code || !s.invite) {
        return Response.json({ error: 'invite-invalid' }, { status: 403 })
      }
      if (s.invite.revoked || invitePayload.iid !== s.invite.iid) {
        return Response.json({ error: 'invite-revoked' }, { status: 403 })
      }
      if (s.invite.joinsUsed >= s.invite.maxJoins) {
        return Response.json({ error: 'invite-expired' }, { status: 403 })
      }
    }
    const nameCheck = sanitizeGuestName(body.name)
    if (nameCheck.error) return Response.json({ error: nameCheck.error }, { status: 400 })
    const avatarSeed = GUEST_AVATAR_SEEDS.has(body.avatarSeed) ? body.avatarSeed : 'portrait-1'
    this.pruneStaleGuestSeats()
    if (Object.keys(s.members).length >= MAX_PLAYERS) {
      return codeOnly
        ? Response.json({ error: 'room-unavailable' }, { status: 403 })
        : Response.json({ error: 'room-full' }, { status: 409 })
    }
    // Turnstile last: its token is single-use, so cheap rejections above
    // must not burn it. Code-only joins were already verified at the
    // edge (before any room lookup) and carry captchaVerified.
    if (
      !(codeOnly && body.captchaVerified === true) &&
      !(await verifyTurnstile(this.env, body.turnstileToken, ip))
    ) {
      return Response.json({ error: 'captcha-failed' }, { status: 403 })
    }
    // Duplicate names get a suffix instead of an error (hangout flow).
    const taken = new Set(Object.values(s.members).map((m) => m.displayName.toLowerCase()))
    let displayName = nameCheck.name
    for (let n = 2; taken.has(displayName.toLowerCase()); n++) {
      const suffix = ` (${n})`
      displayName = `${nameCheck.name.slice(0, 20 - suffix.length)}${suffix}`
    }
    const guestId = `guest:${crypto.randomUUID()}`
    const now = Date.now()
    s.members[guestId] = {
      role: 'guest',
      isGuest: true,
      displayName,
      avatarSeed,
      joinedAt: now,
      guestClaimAt: now,
    }
    s.playerNames[guestId] = displayName
    if (s.status !== 'lobby' && !(guestId in s.scores)) s.scores[guestId] = 0
    s.guestIds.push(guestId)
    if (!codeOnly) s.invite.joinsUsed += 1
    const guestToken = await signGuestPayload(this.env, {
      v: 1,
      code: s.code,
      gid: guestId,
      exp: Math.floor((now + GUEST_TOKEN_TTL_MS) / 1000),
    })
    await this.publish()
    return Response.json({ guestId, guestToken, displayName, avatarSeed }, { status: 201 })
  }

  async closeRoom(reason) {
    const s = this.state
    if (!s || ['closed', 'expired'].includes(s.status)) return
    s.status = 'closed'
    s.closedAt = Date.now()
    s.hostDisconnectedAt = null
    await this.save()
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { type: 'room-closed', protocolVersion: PROTOCOL_VERSION, reason })
      try { ws.close(1000, reason) } catch { /* gone */ }
    }
    await this.scheduleAlarm()
  }

  // -------------------------------------------------------------- bank

  async refreshBank() {
    const s = this.state
    if (!s?.bankOrigin || !this.env.BANK_SECRET) return false
    try {
      const headers = { 'x-khed3a-bank-secret': this.env.BANK_SECRET }
      if (this.env.VERCEL_BYPASS_SECRET) headers['x-vercel-protection-bypass'] = this.env.VERCEL_BYPASS_SECRET
      const res = await fetch(`${s.bankOrigin}/api/question-bank`, { headers })
      if (!res.ok) throw new Error(`bank fetch ${res.status}`)
      const data = await res.json()
      if (!data || typeof data.version !== 'string' || !Array.isArray(data.riddles) || !data.riddles.length) {
        throw new Error('bank payload invalid')
      }
      s.bank = {
        version: data.version,
        categories: Array.isArray(data.categories) ? data.categories : [],
        riddles: data.riddles,
        fetchedAt: Date.now(),
      }
      s.bankStale = false
      // Re-validate the lobby config against the real category list.
      s.config = validateConfig(s.config, s.bank.categories.map((c) => c.id))
      await this.save()
      return true
    } catch {
      if (s.bank && Date.now() - s.bank.fetchedAt < BANK_CACHE_TTL_MS) {
        s.bankStale = true
        await this.save()
        return true
      }
      return false
    }
  }

  bankCategoryIds() {
    return this.state.bank?.categories?.map((c) => c.id) || null
  }

  filteredRiddles() {
    const s = this.state
    const all = s.bank?.riddles || []
    const selected = Array.isArray(s.config.categories) && s.config.categories.length
      ? s.config.categories
      : null
    const pool = selected
      ? all.filter((r) => selected.includes(r.category))
      : s.config.category === 'all'
        ? all
        : all.filter((r) => r.category === s.config.category)
    // Port of getFilteredRiddles: 10s games skip hard questions when the
    // easy pool still has at least 15.
    if (s.config.questionSeconds <= 10) {
      const easy = pool.filter((r) => !r.hard)
      if (easy.length >= 15) return easy
    }
    return pool
  }

  // -------------------------------------------------------------- helpers

  onlineUserIds() {
    const online = new Set()
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment()
      if (att?.userId) online.add(att.userId)
    }
    return online
  }

  membersList() {
    const online = this.onlineUserIds()
    return Object.entries(this.state.members)
      .sort((a, b) => a[1].joinedAt - b[1].joinedAt || a[0].localeCompare(b[0]))
      .map(([userId, m]) => ({
        userId,
        displayName: m.displayName,
        role: m.role,
        connectionStatus: online.has(userId) ? 'online' : 'offline',
        joinedAt: m.joinedAt,
        avatarSeed: m.avatarSeed,
        isGuest: m.isGuest === true,
      }))
  }

  currentRiddle() {
    const m = this.state.match
    if (!m) return null
    return m.riddles[m.currentRound] || null
  }

  /** Personalized snapshot: own answer only before reveal; all at reveal. */
  snapshotFor(userId) {
    const s = this.state
    const m = s.match
    const phase = s.status
    let matchView = null
    if (m) {
      const riddle = this.currentRiddle()
      const inReveal = phase === 'reveal' || phase === 'leaderboard'
      const myAnswerRaw = m.answers[userId] || null
      const myAnswer = myAnswerRaw
        ? inReveal
          ? { ...myAnswerRaw }
          : {
              optionIndex: myAnswerRaw.optionIndex,
              elapsedMs: myAnswerRaw.elapsedMs,
              pointsEarned: 0,
              isCorrect: false,
              pendingScore: true,
            }
        : null
      const myLifelineRound = s.lifelineRoundBy[userId]
      matchView = {
        matchId: m.id,
        currentRound: m.currentRound,
        totalRounds: m.riddles.length,
        phaseStartedAt: m.phaseStartedAt,
        phaseEndsAt: m.phaseEndsAt,
        phaseDurationMs: m.phaseDurationMs,
        phaseToken: m.phaseToken,
        riddle: riddle
          ? {
              id: riddle.id,
              category: riddle.category,
              question: riddle.question,
              options: riddle.options,
              hard: riddle.hard === true,
              ...(inReveal
                ? { correctIndex: riddle.correctIndex, explanation: riddle.explanation }
                : {}),
            }
          : null,
        myAnswer,
        answeredIds: Object.keys(m.answers),
        revealedAnswers: inReveal
          ? Object.fromEntries(
              Object.entries(m.answers).map(([id, a]) => [
                id,
                { optionIndex: a.optionIndex, elapsedMs: a.elapsedMs, pointsEarned: a.pointsEarned, isCorrect: a.isCorrect },
              ]),
            )
          : null,
        myEliminatedOptionIndices:
          riddle && myLifelineRound === m.currentRound && phase === 'playing'
            ? pickTwoWrongOptionIndices(riddle, `${userId}:${riddle.id}`)
            : [],
      }
    }
    return {
      type: 'room-state',
      protocolVersion: PROTOCOL_VERSION,
      version: s.version,
      serverNow: Date.now(),
      code: s.code,
      hostId: s.hostId,
      phase,
      settings: s.config,
      members: this.membersList(),
      scores: s.scores,
      playerNames: s.playerNames,
      lifelineUsedBy: s.lifelineUsedBy,
      bankVersion: s.bank?.version || null,
      bankStale: s.bankStale === true,
      match: matchView,
    }
  }

  send(ws, msg) {
    try { ws.send(JSON.stringify(msg)) } catch { /* socket gone */ }
  }

  sendError(ws, code, message) {
    this.send(ws, { type: 'error', protocolVersion: PROTOCOL_VERSION, code, message })
  }

  async publish() {
    const s = this.state
    s.version += 1
    s.updatedAt = Date.now()
    await this.save()
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment()
      if (att?.userId && s.members[att.userId]) this.send(ws, this.snapshotFor(att.userId))
    }
    await this.scheduleAlarm()
  }

  async scheduleAlarm() {
    const s = this.state
    if (!s) { await this.ctx.storage.deleteAlarm(); return }
    const candidates = []
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment()
      if (!att?.userId) candidates.push((att?.connectedAt || Date.now()) + AUTH_DEADLINE_MS)
    }
    if (s.status === 'closed' || s.status === 'expired') {
      candidates.push((s.closedAt || Date.now()) + TOMBSTONE_MS)
    } else {
      candidates.push(s.expiresAt)
    }
    const m = s.match
    if (m && (s.status === 'playing' || s.status === 'reveal')) candidates.push(m.phaseEndsAt)
    if (m?.earlyRevealAt) candidates.push(m.earlyRevealAt)
    if (s.hostDisconnectedAt) candidates.push(s.hostDisconnectedAt + HOST_PROMOTION_GRACE_MS)
    if (m?.writeBack && !m.writeBack.done) candidates.push(m.writeBack.nextRetryAt || Date.now() + 5000)
    const next = Math.min(...candidates)
    await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 250))
  }

  touchHostActivity(userId) {
    const s = this.state
    if (userId === s.hostId && !['closed', 'expired'].includes(s.status)) {
      s.expiresAt = Math.max(s.expiresAt, Date.now() + ROOM_TTL_MS)
      s.hostDisconnectedAt = null
    }
  }

  // -------------------------------------------------------------- game flow

  async startGame() {
    const s = this.state
    const ok = await this.refreshBank()
    if (!ok || !s.bank) return { error: 'Question bank unavailable' }
    const available = this.filteredRiddles()
    if (!available.length) return { error: 'No questions available' }
    const { drawn, playedIds } = drawSessionRiddles(
      available,
      Math.min(s.config.totalRounds, available.length),
      Array.isArray(s.playedRiddleIds) ? s.playedRiddleIds : [],
      Array.isArray(s.lastMatchRiddleIds) ? s.lastMatchRiddleIds : []
    )
    s.playedRiddleIds = playedIds
    s.lastMatchRiddleIds = drawn.map((r) => r.id)
    const now = Date.now()
    const durationMs = s.config.questionSeconds * 1000
    s.scores = {}
    for (const [userId, member] of Object.entries(s.members)) {
      s.scores[userId] = 0
      s.playerNames[userId] = member.displayName
    }
    s.lifelineUsedBy = []
    s.lifelineRoundBy = {}
    s.match = {
      id: crypto.randomUUID(),
      riddles: drawn,
      currentRound: 0,
      phaseToken: (s.match?.phaseToken || 0) + 1,
      phaseStartedAt: now,
      phaseDurationMs: durationMs,
      phaseEndsAt: now + durationMs,
      earlyRevealAt: null,
      answers: {},
      roundsHistory: [],
      bankVersion: s.bank.version,
      startedAt: now,
      completedAt: null,
      writeBack: null,
    }
    s.status = 'playing'
    return { ok: true }
  }

  scoreRoundAnswers() {
    const s = this.state
    const m = s.match
    const riddle = this.currentRiddle()
    if (!riddle) return
    for (const [userId, answer] of Object.entries(m.answers)) {
      if (answer.scored) continue
      answer.isCorrect = answer.optionIndex === riddle.correctIndex
      answer.pointsEarned = calculatePoints(answer.isCorrect, answer.elapsedMs, m.phaseDurationMs)
      answer.scored = true
      s.scores[userId] = (s.scores[userId] || 0) + answer.pointsEarned
    }
  }

  async revealRound() {
    const s = this.state
    const m = s.match
    if (!m || s.status !== 'playing') return
    this.scoreRoundAnswers()
    const riddle = this.currentRiddle()
    m.roundsHistory.push({
      round_index: m.currentRound,
      riddle_id: riddle?.id || null,
      category: riddle?.category || null,
      answers: Object.entries(m.answers).map(([userId, a]) => ({
        user_id: userId,
        option_index: a.optionIndex,
        is_correct: a.isCorrect,
        points: a.pointsEarned,
        elapsed_ms: a.elapsedMs,
      })),
    })
    const now = Date.now()
    m.earlyRevealAt = null
    m.phaseToken += 1
    m.phaseStartedAt = now
    m.phaseDurationMs = REVEAL_DURATION_MS
    m.phaseEndsAt = now + REVEAL_DURATION_MS
    s.status = 'reveal'
    await this.publish()
  }

  async advanceAfterReveal() {
    const s = this.state
    const m = s.match
    if (!m || s.status !== 'reveal') return
    const nextRound = m.currentRound + 1
    m.phaseToken += 1
    if (nextRound >= m.riddles.length) {
      s.status = 'leaderboard'
      m.completedAt = Date.now()
      m.phaseStartedAt = m.completedAt
      m.phaseDurationMs = 0
      m.phaseEndsAt = m.completedAt
      m.writeBack = { done: false, tries: 0, nextRetryAt: Date.now() + 3000 }
      await this.publish()
      this.ctx.waitUntil(this.recordMatch())
      return
    }
    const now = Date.now()
    const durationMs = s.config.questionSeconds * 1000
    m.currentRound = nextRound
    m.answers = {}
    m.earlyRevealAt = null
    m.phaseStartedAt = now
    m.phaseDurationMs = durationMs
    m.phaseEndsAt = now + durationMs
    s.status = 'playing'
    await this.publish()
  }

  maybeEarlyReveal() {
    const s = this.state
    const m = s.match
    if (!m || s.status !== 'playing' || m.earlyRevealAt) return
    const online = [...this.onlineUserIds()].filter((id) => s.members[id])
    if (online.length && online.every((id) => m.answers[id])) {
      m.earlyRevealAt = Date.now() + EARLY_REVEAL_MS
    }
  }

  leaderboardRows() {
    const s = this.state
    const ids = new Set([...Object.keys(s.scores), ...Object.keys(s.members)])
    const rows = [...ids].map((id) => ({
      user_id: id,
      display_name: s.members[id]?.displayName || s.playerNames[id] || 'لاعب',
      score: s.scores[id] || 0,
    }))
    rows.sort((a, b) => b.score - a.score || a.display_name.localeCompare(b.display_name, 'ar'))
    let rank = 1
    rows.forEach((row, idx) => {
      if (idx > 0 && row.score < rows[idx - 1].score) rank = idx + 1
      row.rank = rank
    })
    return rows
  }

  async recordMatch() {
    const s = this.state
    const m = s.match
    if (!m?.writeBack || m.writeBack.done) return
    const stats = new Map()
    for (const round of m.roundsHistory) {
      for (const a of round.answers) {
        const st = stats.get(a.user_id) || { correct: 0, answered: 0 }
        st.answered += 1
        if (a.is_correct) st.correct += 1
        stats.set(a.user_id, st)
      }
    }
    // Guests have no profile row: khed3a_match_players.user_id is a uuid
    // FK to profiles and the RPC rejects the whole payload if any player
    // lacks one. Filter guests out of the write-back (they stay in the
    // in-room leaderboard); guestIds also covers guests who already left.
    this.ensureGuestState()
    const guestIdSet = new Set(s.guestIds)
    const players = this.leaderboardRows()
      .filter((row) => !guestIdSet.has(row.user_id) && !s.members[row.user_id]?.isGuest)
      .map((row) => ({
      user_id: row.user_id,
      display_name: row.display_name,
      score: row.score,
      correct_count: stats.get(row.user_id)?.correct || 0,
      answered_count: stats.get(row.user_id)?.answered || 0,
      rank: row.rank,
      lifeline_used: s.lifelineUsedBy.includes(row.user_id),
    }))
    try {
      const res = await fetch(`${this.env.SUPABASE_URL}/rest/v1/rpc/khed3a_cf_record_match`, {
        method: 'POST',
        headers: {
          apikey: this.env.SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${this.env.SUPABASE_SERVICE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_match_id: m.id,
          p_room_code: s.code,
          p_config: s.config,
          p_bank_version: m.bankVersion,
          p_started_at: new Date(m.startedAt).toISOString(),
          p_completed_at: new Date(m.completedAt || Date.now()).toISOString(),
          p_players: players,
          p_rounds: m.roundsHistory,
        }),
      })
      if (res.ok) {
        m.writeBack.done = true
        await this.save()
        return
      }
    } catch { /* retry below */ }
    m.writeBack.tries += 1
    if (m.writeBack.tries >= WRITEBACK_MAX_TRIES) {
      m.writeBack.done = true
    } else {
      m.writeBack.nextRetryAt = Date.now() + Math.min(60000, 3000 * 2 ** m.writeBack.tries)
    }
    await this.save()
    await this.scheduleAlarm()
  }

  promoteHost(excludeUserId) {
    const s = this.state
    this.ensureGuestState()
    const online = this.onlineUserIds()
    const candidates = Object.entries(s.members)
      // Guests never host.
      .filter(([id, m]) => id !== excludeUserId && !m.isGuest)
      .sort((a, b) => {
        const aOnline = online.has(a[0]) ? 0 : 1
        const bOnline = online.has(b[0]) ? 0 : 1
        if (aOnline !== bOnline) return aOnline - bOnline
        return a[1].joinedAt - b[1].joinedAt || a[0].localeCompare(b[0])
      })
    if (!candidates.length) return null
    const [newHostId] = candidates[0]
    if (s.members[s.hostId]) s.members[s.hostId].role = 'guest'
    s.members[newHostId].role = 'host'
    s.hostId = newHostId
    s.hostDisconnectedAt = null
    return newHostId
  }

  // ---------------------------------------------------------------- alarm

  async alarm() {
    const s = await this.load()
    if (!s) return
    const now = Date.now()

    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment()
      if (!att?.userId && now - (att?.connectedAt || now) >= AUTH_DEADLINE_MS) {
        try { ws.close(1008, 'unauthorized') } catch { /* gone */ }
      }
    }

    if ((s.status === 'closed' || s.status === 'expired') && now >= (s.closedAt || 0) + TOMBSTONE_MS) {
      await this.ctx.storage.deleteAll()
      this.state = null
      return
    }

    if (!['closed', 'expired'].includes(s.status) && now >= s.expiresAt) {
      s.status = 'expired'
      s.closedAt = now
      await this.save()
      for (const ws of this.ctx.getWebSockets()) {
        this.send(ws, { type: 'room-closed', protocolVersion: PROTOCOL_VERSION, reason: 'expired' })
        try { ws.close(1000, 'expired') } catch { /* gone */ }
      }
      await this.scheduleAlarm()
      return
    }

    // Host vanished (tab close / network): promote after the grace window.
    if (s.hostDisconnectedAt && now >= s.hostDisconnectedAt + HOST_PROMOTION_GRACE_MS) {
      const online = this.onlineUserIds()
      if (!online.has(s.hostId)) {
        const promoted = this.promoteHost(s.hostId)
        if (promoted) {
          await this.publish()
        } else {
          // Only guests (or nobody) left: a guest never becomes host.
          await this.closeRoom('host-left')
          return
        }
      } else {
        s.hostDisconnectedAt = null
        await this.save()
      }
    }

    const m = s.match
    if (m?.writeBack && !m.writeBack.done && now >= (m.writeBack.nextRetryAt || 0)) {
      await this.recordMatch()
    }
    if (s.status === 'playing' && m) {
      if (m.earlyRevealAt && now >= m.earlyRevealAt) { await this.revealRound(); return }
      if (now >= m.phaseEndsAt) { await this.revealRound(); return }
    }
    if (s.status === 'reveal' && m && now >= m.phaseEndsAt) { await this.advanceAfterReveal(); return }
    await this.scheduleAlarm()
  }

  // ------------------------------------------------------------ ws events

  async webSocketMessage(ws, raw) {
    const s = await this.load()
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    const att = ws.deserializeAttachment() || {}

    const now = Date.now()
    const window = (att.msgWindow || []).filter((t) => now - t < 60000)
    window.push(now)
    if (window.length > MAX_MSGS_PER_MIN) {
      this.sendError(ws, 'rate-limited', 'Too many requests; slow down')
      try { ws.close(1008, 'rate-limited') } catch { /* gone */ }
      return
    }
    att.msgWindow = window
    ws.serializeAttachment(att)

    if (!att.userId) {
      if (msg.type !== 'join') {
        this.sendError(ws, 'unauthorized', 'Account required')
        try { ws.close(1008, 'unauthorized') } catch { /* gone */ }
        return
      }
      await this.handleJoin(ws, msg)
      return
    }

    if (!s) {
      this.sendError(ws, 'room-not-found', 'Room not found')
      return
    }
    const userId = att.userId
    if (!s.members[userId]) {
      this.sendError(ws, 'not-member', 'Not a member of this room')
      try { ws.close(1008, 'not-member') } catch { /* gone */ }
      return
    }
    this.touchHostActivity(userId)

    switch (msg.type) {
      case 'ping':
        this.send(ws, { type: 'pong', protocolVersion: PROTOCOL_VERSION, serverNow: Date.now() })
        return
      case 'reauth': {
        if (att.isGuest) return // guest token has no refresh cycle
        const claims = await verifySupabaseJwt(this.env, msg.token)
        if (!claims || claims.sub !== userId) {
          this.sendError(ws, 'unauthorized', 'Account required')
          try { ws.close(1008, 'unauthorized') } catch { /* gone */ }
        }
        return
      }
      case 'update-settings': return this.handleUpdateSettings(ws, userId, msg)
      case 'start-game': return this.handleStartGame(ws, userId)
      case 'play-again': return this.handlePlayAgain(ws, userId)
      case 'submit-answer': return this.handleSubmitAnswer(ws, userId, msg)
      case 'use-lifeline': return this.handleUseLifeline(ws, userId, msg)
      case 'chat': return this.handleChat(ws, userId, msg)
      case 'kick': return this.handleKick(ws, userId, msg)
      case 'leave': return this.handleLeave(ws, userId)
      default:
        return
    }
  }

  /** Guest seat restore: guestToken + seat only. Invite expiry or
   * revoke never affects a guest already inside (Mickey's rule). */
  async handleGuestWsJoin(ws, msg) {
    const s = this.state
    const fail = (code, message) => {
      this.sendError(ws, code, message)
      try { ws.close(1008, code) } catch { /* gone */ }
    }
    if (s.status === 'expired' || s.expiresAt <= Date.now()) {
      return fail('room-expired', 'Room invitation has expired')
    }
    const payload = await verifyGuestPayload(this.env, msg.guestToken)
    const guestId = payload?.gid
    if (!payload || payload.code !== s.code || typeof guestId !== 'string') {
      return fail('unauthorized', 'Guest session invalid')
    }
    const member = s.members[guestId]
    if (!member?.isGuest) return fail('unauthorized', 'Guest session invalid')
    member.guestClaimAt = null
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && other.deserializeAttachment()?.userId === guestId) {
        try { other.close(1000, 'replaced') } catch { /* gone */ }
      }
    }
    const att = ws.deserializeAttachment() || {}
    ws.serializeAttachment({
      userId: guestId,
      isGuest: true,
      connectedAt: Date.now(),
      msgWindow: [],
      ip: att.ip || '',
    })
    this.send(ws, {
      type: 'joined',
      protocolVersion: PROTOCOL_VERSION,
      you: { userId: guestId, role: member.role, isGuest: true },
      rejoined: true,
    })
    await this.publish()
  }

  async handleJoin(ws, msg) {
    const s = await this.load()
    if (!s || s.status === 'closed') {
      this.sendError(ws, 'room-not-found', 'Room not found')
      try { ws.close(1008, 'room-not-found') } catch { /* gone */ }
      return
    }
    this.ensureGuestState()
    if (typeof msg.guestToken === 'string' && msg.guestToken) {
      return this.handleGuestWsJoin(ws, msg)
    }
    const claims = await verifySupabaseJwt(this.env, msg.token)
    if (!claims) {
      this.sendError(ws, 'unauthorized', 'Account required')
      try { ws.close(1008, 'unauthorized') } catch { /* gone */ }
      return
    }
    const profile = await fetchProfile(this.env, claims.sub)
    if (!profile) {
      this.sendError(ws, 'account-required', 'Account profile missing')
      try { ws.close(1008, 'account-required') } catch { /* gone */ }
      return
    }
    const userId = claims.sub
    const existing = s.members[userId]

    if (s.status === 'expired' || s.expiresAt <= Date.now()) {
      this.sendError(ws, 'room-expired', 'Room invitation has expired')
      try { ws.close(1008, 'room-expired') } catch { /* gone */ }
      return
    }
    const displayName = cleanDisplayName(msg.displayName, existing?.displayName || profile.display_name || profile.username)
    if (!existing) {
      if (Object.keys(s.members).length >= MAX_PLAYERS) {
        this.sendError(ws, 'room-full', 'Room is full')
        try { ws.close(1008, 'room-full') } catch { /* gone */ }
        return
      }
      s.members[userId] = {
        role: 'guest',
        displayName,
        avatarSeed: profile.avatar_seed || '',
        joinedAt: Date.now(),
      }
      s.playerNames[userId] = displayName
      if (s.status !== 'lobby' && !(userId in s.scores)) s.scores[userId] = 0
    } else if (typeof msg.displayName === 'string' && msg.displayName.trim()) {
      existing.displayName = displayName
      s.playerNames[userId] = displayName
    }
    const joinAtt = ws.deserializeAttachment() || {}
    const bankOrigin = allowedBankOrigin(msg.bankOrigin)
    if (bankOrigin && bankOrigin !== s.bankOrigin) {
      s.bankOrigin = bankOrigin
      this.ctx.waitUntil(this.refreshBank().then(() => this.publish()).catch(() => {}))
    }
    // One live socket per user: drop older duplicates.
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && other.deserializeAttachment()?.userId === userId) {
        try { other.close(1000, 'replaced') } catch { /* gone */ }
      }
    }
    ws.serializeAttachment({ userId, connectedAt: Date.now(), msgWindow: [], ip: joinAtt.ip || '' })
    this.touchHostActivity(userId)
    this.send(ws, {
      type: 'joined',
      protocolVersion: PROTOCOL_VERSION,
      you: { userId, role: s.members[userId].role },
      rejoined: Boolean(existing),
    })
    await this.publish()
  }

  async handleUpdateSettings(ws, userId, msg) {
    const s = this.state
    if (s.hostId !== userId) {
      this.sendError(ws, 'host-only', 'Only the host can change room settings')
      return
    }
    if (s.status !== 'lobby') {
      this.sendError(ws, 'config-locked', 'Room is not in lobby state')
      return
    }
    const merged = { ...s.config, ...(msg.settings || {}) }
    // A legacy client sends only `category`; don't let the stored
    // categories[]/categoriesAll override its explicit single choice.
    // Likewise a new client's categories[] replaces any stored legacy value.
    if (msg.settings && !('categories' in msg.settings) && 'category' in msg.settings) {
      delete merged.categories
      delete merged.categoriesAll
    }
    if (msg.settings && 'categories' in msg.settings) {
      delete merged.categoriesAll
      delete merged.category
    }
    s.config = validateConfig(merged, this.bankCategoryIds())
    await this.publish()
  }

  async handleStartGame(ws, userId) {
    const s = this.state
    if (s.hostId !== userId) {
      this.sendError(ws, 'host-only', 'Only the host can change room settings')
      return
    }
    if (s.status !== 'lobby') {
      this.sendError(ws, 'not-lobby', 'Room is not in lobby state')
      return
    }
    const result = await this.startGame()
    if (result.error) {
      this.sendError(ws, 'bank-unavailable', result.error)
      return
    }
    await this.publish()
  }

  async handlePlayAgain(ws, userId) {
    const s = this.state
    if (s.hostId !== userId) {
      this.sendError(ws, 'host-only', 'Only the host can change room settings')
      return
    }
    if (s.status !== 'leaderboard') return
    s.status = 'lobby'
    s.match = null
    s.scores = {}
    s.lifelineUsedBy = []
    s.lifelineRoundBy = {}
    await this.publish()
  }

  async handleSubmitAnswer(ws, userId, msg) {
    const s = this.state
    const m = s.match
    if (!m || s.status !== 'playing') {
      this.sendError(ws, 'round-closed', 'Round is not accepting answers')
      return
    }
    if (msg.roundIndex !== m.currentRound) {
      this.sendError(ws, 'round-closed', 'Round already closed')
      return
    }
    const optionIndex = Number(msg.optionIndex)
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 3) {
      this.sendError(ws, 'invalid-option', 'Invalid answer option')
      return
    }
    if (m.answers[userId]) {
      this.sendError(ws, 'already-answered', 'Already answered this round')
      return
    }
    const now = Date.now()
    if (now >= m.phaseEndsAt) {
      this.sendError(ws, 'round-closed', 'Round already closed')
      return
    }
    const elapsedMs = Math.max(0, Math.min(m.phaseDurationMs, now - m.phaseStartedAt))
    m.answers[userId] = { optionIndex, elapsedMs, pointsEarned: 0, isCorrect: false, scored: false }
    this.maybeEarlyReveal()
    await this.publish()
  }

  async handleUseLifeline(ws, userId, msg) {
    const s = this.state
    const m = s.match
    if (!m || s.status !== 'playing') {
      this.sendError(ws, 'round-closed', 'Round is not accepting answers')
      return
    }
    if (msg.roundIndex !== m.currentRound) {
      this.sendError(ws, 'round-closed', 'Round already closed')
      return
    }
    if (m.answers[userId]) {
      this.sendError(ws, 'already-answered', 'Already answered this round')
      return
    }
    if (s.lifelineUsedBy.includes(userId)) {
      this.sendError(ws, 'lifeline-used', 'Lifeline already used')
      return
    }
    s.lifelineUsedBy.push(userId)
    s.lifelineRoundBy[userId] = m.currentRound
    await this.publish()
  }

  // Ephemeral session chat (Mickey's call): relayed live to the room's
  // sockets and never stored — no state write, no snapshot, no history
  // for late joiners. Clients keep messages in memory while they play.
  handleChat(ws, userId, msg) {
    const s = this.state
    const text = (typeof msg.text === 'string' ? msg.text : '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, CHAT_MAX_LENGTH)
    if (!text) return
    const now = Date.now()
    if (!this.chatLastByUser) this.chatLastByUser = new Map()
    const last = this.chatLastByUser.get(userId)
    // Anti-spam: same player too fast, or the exact same text repeated.
    if (last && now - last.at < CHAT_MIN_INTERVAL_MS) return
    if (last && last.text === text && now - last.at < 3000) return
    this.chatLastByUser.set(userId, { text, at: now })
    const event = {
      type: 'chat-message',
      protocolVersion: PROTOCOL_VERSION,
      message: {
        id: crypto.randomUUID(),
        userId,
        name: s.members[userId]?.displayName || 'لاعب',
        text,
        at: now,
      },
    }
    for (const socket of this.ctx.getWebSockets()) {
      const att = socket.deserializeAttachment()
      if (att?.userId && s.members[att.userId]) this.send(socket, event)
    }
  }

  async handleLeave(ws, userId) {
    const s = this.state
    const wasHost = s.hostId === userId
    delete s.members[userId]
    this.send(ws, { type: 'left', protocolVersion: PROTOCOL_VERSION, action: wasHost ? 'promoted' : 'left' })
    try { ws.close(1000, 'left') } catch { /* gone */ }
    if (!Object.keys(s.members).length) {
      s.status = 'closed'
      s.closedAt = Date.now()
      await this.save()
      await this.scheduleAlarm()
      return
    }
    if (wasHost && !this.promoteHost(userId)) {
      // Only guests remain — close instead of promoting a guest.
      await this.closeRoom('host-left')
      return
    }
    this.maybeEarlyReveal()
    await this.publish()
  }

  /** Host kick: any non-host player, account or guest. Removal only —
   * no room ban (Mickey's call): a kicked player can rejoin normally
   * (guest via the invite again; the old guestToken dies with the seat)
   * and the host can kick again. Abuse controls are the join rate
   * limits + invite revoke/regenerate. Host cannot kick themselves. */
  async handleKick(ws, userId, msg) {
    const s = this.state
    this.ensureGuestState()
    if (s.hostId !== userId) {
      this.sendError(ws, 'host-only', 'Only the host can kick players')
      return
    }
    const targetId = typeof msg.userId === 'string' ? msg.userId : ''
    if (!targetId || targetId === userId || targetId === s.hostId) return
    const target = s.members[targetId]
    if (!target) return
    delete s.members[targetId]
    delete s.playerNames[targetId]
    if (!s.match?.answers?.[targetId]) delete s.scores[targetId]
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.deserializeAttachment()?.userId === targetId) {
        this.sendError(socket, 'kicked', 'الهوست طردك من الروم')
        try { socket.close(1008, 'kicked') } catch { /* gone */ }
      }
    }
    this.maybeEarlyReveal()
    await this.publish()
  }

  async webSocketClose(ws) {
    const s = await this.load()
    if (!s) return
    const att = ws.deserializeAttachment()
    const userId = att?.userId
    if (userId && s.members[userId]) {
      // Seat is kept for reconnect; only an explicit leave removes it. A
      // vanished host is promoted after the reconnect grace window.
      const stillOnline = [...this.ctx.getWebSockets()].some(
        (other) => other !== ws && other.deserializeAttachment()?.userId === userId,
      )
      if (!stillOnline && s.hostId === userId && !['closed', 'expired'].includes(s.status)) {
        s.hostDisconnectedAt = Date.now()
      }
      this.maybeEarlyReveal()
    }
    await this.publish()
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws)
  }
}
