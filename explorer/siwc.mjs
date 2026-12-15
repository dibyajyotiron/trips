// Local Sign in with ChatGPT. See https://developers.openai.com/siwc/token-sharing-open-source
// Node 22+, single-process loopback server. Never serve the project root or log callback URLs.
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { registrationStore } from './registration-store.mjs'

const ISSUER = 'https://auth.openai.com'
const API = 'https://api.openai.com/v1'
const GRANT = 'chatgpt.tokens.use.direct'
const APP = 'Trips'
const DESKTOP = process.env.TRIPS_DESKTOP === '1'
const registrations = registrationStore(DESKTOP)
const SID = 'trips_sid'
const FLOW = 'trips_flow'
const sessions = new Map()
const pending = new Map()
const opaque = () => randomBytes(32).toString('base64url')
const digest = value => createHash('sha256').update(value).digest('base64url')
const validString = value => typeof value === 'string' && value.length > 0
const assert = condition => { if (!condition) throw new Error('Invalid authentication data') }
const authFailure = reason => Object.assign(new Error('Sign-in failed'), { reason })
const planAllowed = scope => {
  const granted = new Set(String(scope).split(/\s+/))
  return granted.has(GRANT) && granted.has('resource.invoke')
}

function remember(host, client, subject, enabled) {
  const data = registrations.load()
  // A moved or reset registration file cannot inherit an earlier host's login.
  assert(data.host === host)
  let account = data.accounts.find(item => item.client === client)
  if (!account) {
    account = {
      id: randomUUID(), label: 'Account ' + (data.accounts.length + 1),
      client, subject: digest(subject), welcomed: false
    }
    data.accounts.push(account)
  }
  if (account.subject !== digest(subject)) throw authFailure('account')
  const welcome = enabled && !account.welcomed
  if (welcome) account.welcomed = true
  data.last = account.id
  registrations.save(data)
  return { account, welcome }
}

function isLocal(req) {
  const port = req.socket.localPort
  const host = '127.0.0.1:' + port
  const peer = req.socket.remoteAddress
  return (peer === '127.0.0.1' || peer === '::ffff:127.0.0.1') &&
    req.headers.host === host &&
    (req.method !== 'POST' || req.headers.origin === 'http://' + host)
}

function cookie(req, name) {
  const values = (req.headers.cookie || '').split(';').map(x => x.trim())
    .filter(x => x.startsWith(name + '='))
  return values.length === 1 ? values[0].slice(name.length + 1) : ''
}
const setCookie = (key, value) => key + '=' + value + '; HttpOnly; SameSite=Lax; Path=/' + (value ? '' : '; Max-Age=0')
function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
  return true
}
function redirect(res, url, cookies) {
  res.writeHead(303, { Location: String(url), 'Set-Cookie': cookies })
  res.end()
  return true
}

async function start(req, res) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    if ((length += chunk.length) > 2048) return json(res, { error: 'Form too large' }, 413)
    chunks.push(chunk)
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString())
  const data = registrations.load()
  const choice = form.get('account') || data.last || 'new'
  const account = data.accounts.find(item => item.id === choice)
  if (choice !== 'new' && !account) return json(res, { error: 'Unknown account' }, 400)
  const transaction = {
    state: opaque(), nonce: opaque(), verifier: opaque(), account, host: data.host,
    expires: Date.now() + 600_000,
    uri: 'http://' + req.headers.host + '/auth/callback'
  }
  const params = new URLSearchParams({
    client_id: account?.client || 'dynamic_agent_client',
    ext_agent_host_id: data.host, response_type: 'code', redirect_uri: transaction.uri,
    scope: 'openid profile email offline_access resource.invoke ' + GRANT,
    resource: API, state: transaction.state, nonce: transaction.nonce,
    code_challenge_method: 'S256', code_challenge: digest(transaction.verifier)
  })
  if (!account) params.set('agent_name_hint', APP)
  if (account && form.get('consent') === 'yes') params.set('prompt', 'consent')
  const flow = opaque()
  pending.delete(cookie(req, FLOW))
  pending.set(flow, transaction)
  const authorizeURL = ISSUER + '/api/accounts/authorize?' + params
  const cookies = [setCookie(FLOW, flow)]
  if (!DESKTOP) return redirect(res, authorizeURL, cookies)
  // WKWebView opens this navigation in the system browser. The HttpOnly
  // cookie stays in WKWebView and is independent of the public OAuth state.
  res.setHeader('Set-Cookie', cookies)
  return json(res, { authorizeURL })
}

async function openai(url, body) {
  try {
    return await fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(12_000),
      ...(body && { method: 'POST', body: new URLSearchParams(body) })
    })
  } catch {
    throw authFailure('network')
  }
}

async function tokens(fields) {
  const result = await openai(ISSUER + '/api/accounts/oauth/token', { ...fields, resource: API })
  if (result.status >= 500 || result.status === 429) throw authFailure('network')
  const value = await result.json()
  if (!result.ok) {
    const code = value?.error?.code || value?.error
    const invalid = ['invalid_grant', 'invalid_refresh_token', 'token_expired',
      'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'].includes(code)
    const reason = invalid ? 'expired' : code === 'invalid_client' ? 'account' : 'verification'
    throw Object.assign(authFailure(reason), { invalid })
  }
  return value
}

// Pin issuer, algorithm and JWKS URL. Do not follow a token-supplied key URL.
async function verifyIdentity(token, client, nonce) {
  assert(validString(token) && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))
  const [h, p, sig] = token.split('.')
  const from64 = part => JSON.parse(Buffer.from(part, 'base64url').toString())
  const header = from64(h)
  assert(header.alg === 'RS256' && validString(header.kid) && !header.crit)
  const result = await openai(ISSUER + '/.well-known/jwks.json')
  if (!result.ok) throw authFailure('network')
  const matches = (await result.json()).keys.filter(key => key.kid === header.kid)
  const key = matches[0]
  assert(matches.length === 1 && key.kty === 'RSA' && (!key.alg || key.alg === 'RS256') &&
    (!key.use || key.use === 'sig') && (!key.key_ops || key.key_ops.includes('verify')))
  const publicKey = createPublicKey({ key, format: 'jwk' })
  assert(verify('RSA-SHA256', Buffer.from(h + '.' + p), publicKey, Buffer.from(sig, 'base64url')))
  const claims = from64(p)
  const now = Date.now() / 1000
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  assert(claims.iss === ISSUER && audience.includes(client) && validString(claims.sub) &&
    (audience.length === 1 || claims.azp === client) &&
    (claims.azp === undefined || claims.azp === client) &&
    Number.isSafeInteger(claims.exp) && claims.exp > now &&
    Number.isSafeInteger(claims.iat) && claims.iat <= now + 5 &&
    (claims.nbf === undefined || (Number.isSafeInteger(claims.nbf) && claims.nbf <= now + 5)) &&
    claims.nonce === nonce)
  return claims
}

function credentials(value, scope = value.scope) {
  const enabled = planAllowed(scope)
  if (enabled) assert(validString(value.access_token) && value.token_type?.toLowerCase() === 'bearer' &&
    Number.isSafeInteger(value.expires_in) && value.expires_in > 0)
  const refreshAt = value.earliest_refresh_at
  return {
    access: enabled ? value.access_token : null,
    refresh: validString(value.refresh_token) ? value.refresh_token : null, scope,
    expires: enabled ? Date.now() + value.expires_in * 1000 : null,
    refreshAfter: Number.isSafeInteger(refreshAt) ? refreshAt * 1000 : Date.parse(refreshAt) || 0
  }
}

async function exchange(tx, query) {
  for (const key of ['client_id', 'code', 'error']) assert(query.getAll(key).length <= 1)
  if (query.has('error')) {
    if (query.get('error') === 'access_denied') return { status: 'cancelled' }
    throw authFailure('verification')
  }
  const client = query.get('client_id') ?? tx.account?.client
  assert(validString(client) && client !== 'dynamic_agent_client' && validString(query.get('code')))
  if (tx.account && client !== tx.account.client) throw authFailure('account')
  const value = await tokens({
    grant_type: 'authorization_code', client_id: client, code: query.get('code'),
    code_verifier: tx.verifier, redirect_uri: tx.uri
  })
  const claims = await verifyIdentity(value.id_token, client, tx.nonce)
  if (tx.account && tx.account.subject !== digest(claims.sub)) throw authFailure('account')
  return { host: tx.host, client, subject: claims.sub, name: claims.name, auth: credentials(value) }
}

// Only the original cookie holder may commit the new account, replace the
// previous session or receive a SID. No identity data goes to the callback tab.
function activate(req, { host, client, subject, name, auth }) {
  const { account, welcome } = remember(host, client, subject, !!auth.access)
  const id = opaque()
  const previous = cookie(req, SID)
  const old = sessions.get(previous)
  sessions.delete(previous)
  // Keep an existing account active until verification of the replacement is complete.
  if (old) old.controller.abort()
  sessions.set(id, {
    ...auth, account, name: validString(name) ? name : account.label,
    controller: new AbortController(), until: Date.now() + 86_400_000
  })
  const status = welcome ? 'welcome' : auth.access ? 'connected' : 'identity'
  return { id, status }
}

function claim(req, res) {
  const flow = cookie(req, FLOW)
  const tx = pending.get(flow)
  if (!tx) return json(res, { status: 'failed', reason: 'expired' })
  if (!tx.result) return json(res, { status: 'pending' })
  pending.delete(flow)
  const cookies = [setCookie(FLOW, '')]
  let { status, reason } = tx.result
  if (tx.result.auth) {
    try {
      const session = activate(req, tx.result)
      status = session.status
      cookies.push(setCookie(SID, session.id))
    } catch (error) {
      status = 'failed'
      reason = error.reason === 'account' ? 'account' : 'storage'
    }
  }
  if (!DESKTOP) return redirect(res, '/?auth=' + status + (reason ? '&reason=' + reason : ''), cookies)
  res.setHeader('Set-Cookie', cookies)
  return json(res, { status, reason })
}

function completionPage(res, result) {
  // Only render fixed strings. The redirect strips the code and state from
  // the address bar before the page is displayed in the system browser.
  const heading = result === 'ok' ? 'Sign-in complete' :
    result === 'cancelled' ? 'Sign-in cancelled' : 'Sign-in could not finish'
  const message = result === 'ok' ? 'Return to Trips on your Mac. You can close this tab.' :
    'Return to Trips on your Mac to try again.'
  const nonce = opaque()
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; style-src 'nonce-" + nonce + "'")
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Trips · ${heading}</title>
    <style nonce="${nonce}">body{display:grid;place-items:center;margin:0;min-height:100vh;
      color:#f7f8fa;background:#101c27;font:17px system-ui;text-align:center}
      main{padding:24px}b{letter-spacing:.12em;color:#a4decf}h1{letter-spacing:-.04em}
      p{color:#c5ced9;line-height:1.6}</style>
    <main><b>TRIPS</b><h1>${heading}</h1><p>${message}</p></main></html>`)
  return true
}

async function callback(req, res, query) {
  if (DESKTOP && query.size === 1 && query.has('done')) return completionPage(res, query.get('done'))
  // The system browser has a separate cookie jar. Match its callback to
  // the pending state without treating that state as a session credential.
  const state = query.get('state')
  const flow = DESKTOP ? [...pending].find(([, item]) => item.state === state)?.[0] : cookie(req, FLOW)
  const tx = pending.get(flow)
  const expired = () => redirect(res, DESKTOP ? '/auth/callback?done=failed' : '/?auth=failed&reason=expired', [])
  if (!tx || tx.used || query.getAll('state').length !== 1 || tx.state !== state) return expired()
  tx.used = true // Consume before the first await, including failed or cancelled attempts.
  try {
    tx.result = await exchange(tx, query)
  } catch (error) {
    const reason = ['account', 'network', 'expired'].includes(error.reason) ? error.reason : 'verification'
    tx.result = { status: 'failed', reason }
  }
  // A logout, timeout or subsequent login during the exchange invalidates this attempt.
  if (pending.get(flow) !== tx || tx.expires <= Date.now()) {
    pending.delete(flow)
    return expired()
  }
  if (!DESKTOP) return claim(req, res)
  tx.expires = Math.min(tx.expires, Date.now() + 120_000)
  return redirect(res, '/auth/callback?done=' + (tx.result.status || 'ok'), [])
}

async function revoke(session) {
  if (!session) return true
  session.controller.abort()
  try { await session.renewing } catch { /* Still attempt to revoke the last refresh token. */ }
  if (!session.refresh) return true
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const doc = await openai(ISSUER + '/.well-known/openid-configuration')
      assert(doc.ok)
      const { issuer, revocation_endpoint: endpoint } = await doc.json()
      assert(issuer === ISSUER && new URL(endpoint).origin === ISSUER)
      const result = await openai(endpoint, {
        token: session.refresh, token_type_hint: 'refresh_token', client_id: session.account.client
      })
      if (result.status < 500) return result.status === 200
    } catch { /* One bounded retry on a temporary failure. */ }
    if (!attempt) await delay(250)
  }
  return false
}

function sweep() {
  const now = Date.now()
  for (const [id, tx] of pending) if (tx.expires <= now) pending.delete(id)
  for (const [id, session] of sessions) {
    if (session.until <= now || (session.access && !session.refresh && session.expires <= now)) {
      sessions.delete(id)
      session.controller.abort()
    }
  }
}
setInterval(sweep, 60_000).unref()

export async function authRoutes(req, res) {
  if (!req.url.startsWith('/auth/')) return false
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  if (!isLocal(req)) return json(res, { error: 'Open the app at 127.0.0.1 to sign in.' }, 403)
  const url = new URL(req.url, 'http://' + req.headers.host)
  const path = url.pathname
  const desktopResult = DESKTOP && path === '/auth/desktop-result'
  const cancel = DESKTOP && path === '/auth/cancel'
  if (!desktopResult && !cancel && !['/auth/status', '/auth/callback', '/auth/login', '/auth/logout'].includes(path)) {
    return json(res, { error: 'Unknown route' }, 404)
  }
  const method = desktopResult || cancel || path === '/auth/login' || path === '/auth/logout' ? 'POST' : 'GET'
  if (req.method !== method) return json(res, { error: 'Method not allowed' }, 405)
  sweep()
  try {
    if (path === '/auth/login') return await start(req, res)
    if (path === '/auth/callback') return await callback(req, res, url.searchParams)
    if (cancel) {
      pending.delete(cookie(req, FLOW))
      res.setHeader('Set-Cookie', [setCookie(FLOW, '')])
      return json(res, {status:'cancelled'})
    }
    if (desktopResult) return claim(req, res)
    const id = cookie(req, SID)
    const session = sessions.get(id)
    if (path === '/auth/logout') {
      sessions.delete(id)
      pending.delete(cookie(req, FLOW))
      res.setHeader('Set-Cookie', [setCookie(SID, ''), setCookie(FLOW, '')])
      return json(res, { signedIn: false, desktop: DESKTOP, revoked: await revoke(session) })
    }
    const { accounts } = registrations.load()
    return json(res, {
      desktop: DESKTOP, pending: DESKTOP && pending.has(cookie(req, FLOW)),
      expiresAt: session ? (session.access && !session.refresh ? Math.min(session.expires, session.until) : session.until) : null,
      signedIn: !!session, planEnabled: !!session?.access, name: session?.name || null,
      accounts: accounts.map(({ id, label }) => ({ id, label })), activeId: session?.account.id || null
    })
  } catch {
    // Never expose codes, tokens, authorization URLs, or upstream diagnostics.
    if (path === '/auth/callback') return redirect(res,
      DESKTOP ? '/auth/callback?done=failed' : '/?auth=failed&reason=verification', [])
    if (path === '/auth/login' && !DESKTOP) return redirect(res, '/?auth=failed&reason=storage', [])
    return json(res, { error: 'Trips could not read its account settings. Check local data folder permissions.' }, 500)
  }
}

async function renew(session) {
  const value = await tokens({
    grant_type: 'refresh_token', client_id: session.account.client, refresh_token: session.refresh
  })
  assert(validString(value.refresh_token))
  Object.assign(session, credentials(value, value.scope ?? session.scope))
}

const problem = (status, message) => Response.json({ error: { message } }, { status })

// This is a local permission check only. The provider still enforces plan eligibility.
export function planStatus(req) {
  if (!isLocal(req)) return false
  const session = sessions.get(cookie(req, SID))
  return !!(session?.access && !session.controller.signal.aborted && session.until > Date.now() &&
    (session.expires > Date.now() || session.refresh))
}

async function planFetch(session, path, options) {
  const access = session.access
  const response = await fetch(API + path, {
    ...options, redirect: 'error', headers: { ...options.headers, Authorization: 'Bearer ' + access }
  })
  // Pause use of a rejected grant without logging out a verified identity,
  // dropping the revocation handle or invalidating a newer token in flight.
  if (response.status === 401 && session.access === access) session.access = null
  return response
}

async function selectModel(session) {
  const response = await planFetch(session, '/models', {
    signal: AbortSignal.any([session.controller.signal, AbortSignal.timeout(12_000)])
  })
  if (!response.ok) return response
  const { models } = await response.json()
  const visible = Array.isArray(models) ? models
    .filter(item => item.visibility === 'list' && validString(item.slug))
    .map(item => item.slug) : []
  const sol = visible.filter(slug => /^gpt-\d+(?:\.\d+)?-sol$/.test(slug))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  // Account catalogs can differ. Prefer the existing choices, then a listed
  // general-purpose GPT model in the order returned by the provider.
  return visible.includes('gpt-6-astra') ? 'gpt-6-astra' : sol[0] ||
    visible.find(slug => /^gpt-\d+(?:\.\d+)?(?:-(?:astra|mini|nano))?$/.test(slug)) ||
    problem(403, 'The selected ChatGPT account has no compatible model. Check your account or workspace.')
}

// Only call from the authorized local travel route. Build the prompt and options on the server.
// Returns fetch's original streaming Response. The caller must require response.completed.
export async function planRequest(req, body, signal) {
  if (req.method !== 'POST' || !isLocal(req)) return problem(403, 'Use the local planner.')
  sweep()
  const id = cookie(req, SID)
  const session = sessions.get(id)
  if (!session) return problem(401, 'Continue with ChatGPT to use your plan.')
  if (!session.access) return problem(403, 'Allow ChatGPT plan usage in settings.')
  const now = Date.now()
  if (session.expires <= now || (session.refresh && session.expires <= now + 30_000 && session.refreshAfter <= now)) {
    try {
      if (!session.refresh) throw Object.assign(new Error('Expired'), { invalid: true })
      session.renewing ??= renew(session).finally(() => { session.renewing = null })
      await session.renewing
    } catch (error) {
      if (error.reason === 'account') {
        session.access = null
        return problem(401, 'Sign in with another account or register Trips again.')
      }
      if (!error.invalid) return problem(503, 'Could not refresh ChatGPT access. Try again later.')
      sessions.delete(id)
      session.controller.abort()
      return problem(401, 'Sign in again to continue.')
    }
  }
  if (!session.access || session.controller.signal.aborted) return problem(403, 'ChatGPT plan access is disabled.')
  const input = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.input
  const { instructions, tools, tool_choice, text, reasoning, include } = body
  let model = body.model
  if (!model) {
    session.catalog ??= selectModel(session).finally(() => { session.catalog = null })
    model = await session.catalog
    if (model instanceof Response) return model.clone()
  }
  if (!session.access || session.controller.signal.aborted) return problem(403, 'ChatGPT plan access is disabled.')
  return planFetch(session, '/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({
      model, instructions, input, tools, tool_choice, text, reasoning, include, store: false, stream: true
    }),
    signal: signal ? AbortSignal.any([signal, session.controller.signal]) : session.controller.signal
  })
}
