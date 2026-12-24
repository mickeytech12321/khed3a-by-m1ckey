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
        lifelineRoundBy: {}, // userId -> roundIndex where the lifeline was spent
        match: null,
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

    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair)
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment({ userId: null, connectedAt: Date.now(), msgWindow: [] })
      await this.scheduleAlarm()
      return new Response(null, { status: 101, webSocket: client })
    }

    return new Response('not found', { status: 404 })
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
    const drawn = shuffle(available).slice(0, Math.min(s.config.totalRounds, available.length))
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
    const players = this.leaderboardRows().map((row) => ({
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
    const online = this.onlineUserIds()
    const candidates = Object.entries(s.members)
      .filter(([id]) => id !== excludeUserId)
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
          s.hostDisconnectedAt = null
          await this.save()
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
      case 'leave': return this.handleLeave(ws, userId)
      default:
        return
    }
  }

  async handleJoin(ws, msg) {
    const s = await this.load()
    if (!s || s.status === 'closed') {
      this.sendError(ws, 'room-not-found', 'Room not found')
      try { ws.close(1008, 'room-not-found') } catch { /* gone */ }
      return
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
    ws.serializeAttachment({ userId, connectedAt: Date.now(), msgWindow: [] })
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
    if (wasHost) this.promoteHost(userId)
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
