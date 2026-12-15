// Optional Wego API authorization for this browser. Wego documents the
// public client, scopes and loopback callback at https://agents.wego.com/authentication/
import { createHash, randomBytes } from 'node:crypto'

const CLIENT = '251815b9647317f4895122fd4924b7d44541d8fcc27be528435e3ad9bbf7e1ee'
const OAUTH = 'https://auth.wego.com/user-auth/v2/users/oauth/'
const FLOW = 'trips_wego_flow'
const SID = 'trips_wego_sid'
const WINDOW = 10 * 60_000
const MAX_AGE = 8 * 3600_000
const opaque = () => randomBytes(32).toString('base64url')
const hash = value => createHash('sha256').update(value).digest('base64url')
const failure = 'Wego sign-in could not be completed. Please try again.'
const expired = 'This Wego sign-in expired. Please start again.'
const disconnected = () => ({ connected: false, expiresAt: null })

function local(req, callback = false) {
  const { localPort, remoteAddress } = req.socket || {}
  const host = '127.0.0.1:' + localPort
  const origin = 'http://' + host
  return Number.isInteger(localPort) && localPort > 0 && localPort <= 65535 &&
    (remoteAddress === '127.0.0.1' || remoteAddress === '::ffff:127.0.0.1') &&
    req.headers.host === host && (callback ||
      (req.headers['sec-fetch-site'] !== 'cross-site' &&
      (req.headers.origin === origin || (req.method === 'GET' && !req.headers.origin))))
}

function cookie(req, name) {
  const entries = (req.headers.cookie || '').split(';').map(s => s.trim()).filter(s => s.startsWith(name + '='))
  if (entries.length !== 1) return ''
  const value = entries[0].slice(name.length + 1)
  return /^[\w-]{43}$/.test(value) ? value : ''
}

function setCookie(name, value = '') {
  const path = name === FLOW ? '/wego/' : '/'
  return name + '=' + value + '; Path=' + path + '; HttpOnly; SameSite=Strict' +
    (value ? (name === FLOW ? '; Max-Age=600' : '') : '; Max-Age=0')
}

function json(res, payload, code = 200, cookies) {
  if (cookies) res.setHeader('Set-Cookie', cookies)
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
  return true
}

function finish(res) {
  // Clean the authorization code and state from the address bar. The generic
  // landing page has no credentials, session indication, script or external asset.
  res.writeHead(303, { Location: '/callback' })
  res.end()
  return true
}

function landing(res) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" })
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Return to Trips</title><style>body{margin:0;min-height:100vh;background:#10191e;color:#f4f6f0;display:grid;' +
    'place-items:center;font:17px/1.5 -apple-system,system-ui,sans-serif}main{padding:32px;max-width:25em}p{color:#c6d4db}' +
    'small{color:#9de2cd;letter-spacing:.14em}h1{font-weight:500;letter-spacing:-.04em}</style>' +
    '<main><small>TRIPS / WEGO</small><h1>Return to Trips</h1>' +
    '<p>Check your Wego connection in the original Trips window. You can close this tab.</p></main></html>')
  return true
}

async function exchange(tx, code, fetch, now) {
  const response = await fetch(OAUTH + 'token', {
    method: 'POST', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([tx.cancel.signal, AbortSignal.timeout(12000)]),
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: CLIENT,
      redirect_uri: tx.redirect, code_verifier: tx.verifier })
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Error(failure)
  }
  // This is API authorization. We never read identity claims or retain an ID
  // token, refresh token, password, email or account profile.
  const { access_token: access, token_type: type, expires_in: expires, error } = await response.json()
  const seconds = expires === undefined ? 900 : Number(expires)
  if (error || typeof access !== 'string' || access.length > 16384 || !/^[\w.~+/-]+=*$/.test(access) ||
      typeof type !== 'string' || type.toLowerCase() !== 'bearer' ||
      !Number.isSafeInteger(seconds) || seconds <= 0 || (expires !== undefined && !/^\d+$/.test(String(expires)))) {
    throw Error(failure)
  }
  return { access, expiresAt: now() + Math.min(MAX_AGE, seconds * 1000) }
}

export function createWego({ fetch = globalThis.fetch, now = Date.now } = {}) {
  const pending = new Map(), sessions = new Map()
  function remove(map, key) {
    const item = map.get(key)
    if (item) {
      map.delete(key)
      clearTimeout(item.timer)
      item.cancel?.abort()
    }
  }
  function store(map, key, entry) {
    entry.timer = setTimeout(() => remove(map, key), Math.max(0, entry.expiresAt - now())).unref()
    map.set(key, entry)
  }
  function current(map, key, req) {
    const entry = map.get(key)
    if (!entry || entry.host !== req.headers.host) return
    if (entry.expiresAt > now()) return entry
    remove(map, key)
  }
  function session(req) {
    return local(req) && current(sessions, cookie(req, SID), req)
  }
  function wegoEnv(req) {
    return session(req)?.env || process.env
  }
  function wegoStatus(req) {
    const entry = session(req)
    return entry ? { connected: true, expiresAt: entry.expiresAt } : disconnected()
  }

  function login(req, res) {
    remove(pending, cookie(req, FLOW))
    if (pending.size >= 32) return json(res, { error: 'Too many pending Wego sign-ins. Try again later.' }, 429)
    // The original tab holds a secret independent of the public OAuth state.
    // This lets the system browser handle the callback for the native app.
    const flow = opaque()
    const tx = {
      host: req.headers.host, redirect: 'http://' + req.headers.host + '/callback',
      verifier: opaque(), state: opaque(), cancel: new AbortController(), expiresAt: now() + WINDOW
    }
    const params = new URLSearchParams({
      client_id: CLIENT, scope: 'openid profile users', response_type: 'code', redirect_uri: tx.redirect,
      state: tx.state, code_challenge: hash(tx.verifier), code_challenge_method: 'S256'
    })
    store(pending, flow, tx)
    return json(res, { authorizeURL: OAUTH + 'authorize?' + params }, 200, [setCookie(FLOW, flow)])
  }

  async function callback(req, res) {
    if (req.url === '/callback') return landing(res)
    const params = new URL(req.url, 'http://' + req.headers.host).searchParams
    const state = params.get('state')
    if (params.getAll('state').length !== 1 || !state || !/^[\w-]{43}$/.test(state)) return finish(res)
    const match = [...pending].find(([, entry]) => entry.state === state)
    if (!match) return finish(res)
    const [flow] = match
    const tx = current(pending, flow, req)
    if (!tx) return finish(res)
    // Claim state before awaiting network I/O, including cancellation, so
    // duplicate callbacks cannot exchange a code or replace the result.
    delete tx.state
    const code = params.get('code')
    if (params.has('error')) {
      tx.error = params.get('error') === 'access_denied' ? 'Wego sign-in was cancelled.' : failure
    } else if (params.getAll('code').length !== 1 || !code || code.length > 4096 ||
        /[\x00-\x20\x7f]/.test(code) || params.getAll('client_id').length > 1 ||
        (params.has('client_id') && params.get('client_id') !== CLIENT)) {
      tx.error = failure
    } else {
      try {
        const token = await exchange(tx, code, fetch, now)
        if (current(pending, flow, req) === tx) tx.token = token
      } catch { tx.error = failure }
    }
    delete tx.verifier
    return finish(res)
  }

  function claim(req, res) {
    const flow = cookie(req, FLOW)
    const tx = current(pending, flow, req)
    if (!tx) return json(res, { error: expired }, 400, [setCookie(FLOW)])
    if (!tx.error && !tx.token) return json(res, { pending: true, ...disconnected() })
    remove(pending, flow)
    if (tx.error || tx.token.expiresAt <= now()) {
      return json(res, { error: tx.error || expired }, 400, [setCookie(FLOW)])
    }
    const previous = cookie(req, SID)
    if (sessions.size >= 32 && !sessions.has(previous)) {
      return json(res, { error: 'Too many Wego sessions. Disconnect another session first.' }, 429, [setCookie(FLOW)])
    }
    remove(sessions, previous)
    const sid = opaque()
    // One stable view per session preserves supplier backoff across requests.
    // Inherit other server configuration without copying all process secrets.
    const env = Object.assign(Object.create(process.env), { WEGO_ACCESS_TOKEN: tx.token.access })
    store(sessions, sid, { env, host: tx.host, expiresAt: tx.token.expiresAt })
    return json(res, { pending: false, connected: true, expiresAt: tx.token.expiresAt },
      200, [setCookie(FLOW), setCookie(SID, sid)])
  }

  async function wegoRoutes(req, res) {
    const path = req.url.split('?')[0]
    const callbackPath = path === '/callback'
    const status = path === '/wego/status'
    if (!callbackPath && !status && !['/wego/login', '/wego/result', '/wego/logout'].includes(path)) return false
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (!local(req, callbackPath)) return json(res, { error: 'Open Trips locally to connect Wego.' }, 403)
    if (req.method !== (callbackPath || status ? 'GET' : 'POST')) return json(res, { error: 'Method not allowed.' }, 405)
    if (callbackPath) return callback(req, res)
    if (status) return json(res, wegoStatus(req))
    if (path === '/wego/login') return login(req, res)
    if (path === '/wego/result') return claim(req, res)
    remove(pending, cookie(req, FLOW))
    remove(sessions, cookie(req, SID))
    return json(res, disconnected(), 200, [setCookie(FLOW), setCookie(SID)])
  }
  return { wegoRoutes, wegoEnv, wegoStatus }
}

export const { wegoRoutes, wegoEnv, wegoStatus } = createWego()
