import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { createWego } from './wego.mjs'

const host = '127.0.0.1:5173'
const base = 'http://' + host
const oauth = 'https://auth.wego.com/user-auth/v2/users/oauth/'
const secret = 'fake-token.fixture.123'
const token = { access_token: secret, token_type: 'Bearer', expires_in: 3600,
  id_token: 'fake-identity', refresh_token: 'fake-refresh' }
const off = { connected: false, expiresAt: null }
const digest = value => createHash('sha256').update(value).digest('base64url')

function makeRequest(url, cookie = '', options = {}) {
  const callback = url.startsWith('/callback')
  const method = options.method || (callback || url === '/wego/status' ? 'GET' : 'POST')
  return { url, method, socket: { localPort: 5173, remoteAddress: '127.0.0.1', ...options.socket },
    headers: { host, cookie, ...(!callback && { origin: base }), ...options.headers } }
}

function fixture(reply = () => Response.json(token)) {
  const calls = []
  let time = Date.now()
  const now = () => time
  const auth = createWego({ now, fetch: async (url, opts) => {
    calls.push({ url, ...opts })
    return reply(calls.length)
  } })
  async function route(path, cookie, options) {
    const req = makeRequest(path, cookie, options)
    const headers = {}
    let status, body
    const res = {
      setHeader: (name, value) => { headers[name] = value },
      writeHead: (code, values) => { status = code; Object.assign(headers, values) },
      end: data => { body = data }
    }
    const matched = await auth.wegoRoutes(req, res)
    if (matched) {
      assert.equal(headers['Cache-Control'], 'no-store')
      assert.equal(headers['Referrer-Policy'], 'no-referrer')
      for (const value of [secret, token.id_token, token.refresh_token, 'sample-secret-code']) {
        assert(!JSON.stringify([headers, body]).includes(value))
      }
    }
    const json = headers['Content-Type']?.startsWith('application/json') ? JSON.parse(body) : null
    const cookies = (headers['Set-Cookie'] || []).map(c => c.split(';')[0])
    return { status, headers, body, json, cookies, matched }
  }
  async function login() {
    const result = await route('/wego/login')
    assert.equal(result.status, 200)
    const url = new URL(result.json.authorizeURL)
    const state = url.searchParams.get('state')
    const flow = result.cookies[0]
    const callback = '/callback?state=' + state + '&code=sample-secret-code'
    return { result, url, state, flow, callback }
  }
  async function authorized() {
    const { callback, flow } = await login()
    await route(callback)
    const result = await route('/wego/result', flow)
    assert.equal(result.status, 200)
    return result.cookies[1]
  }
  return { ...auth, calls, now, route, login, authorized, tick: ms => { time += ms } }
}

test('public Wego PKCE flow has an independent secret and claims only from the original window', async () => {
  const previous = process.env.WEGO_ACCESS_TOKEN
  const app = fixture()
  const { result, url, state, flow, callback } = await app.login()
  const p = url.searchParams
  assert.equal(url.origin + url.pathname, oauth + 'authorize')
  assert.equal(p.get('redirect_uri'), base + '/callback')
  assert.equal(p.get('response_type'), 'code')
  assert.equal(p.get('scope'), 'openid profile users')
  assert.equal(p.get('code_challenge_method'), 'S256')
  assert(!p.has('client_secret') && !p.has('code_verifier'))
  assert.match(state, /^[\w-]{43}$/)
  assert(!url.href.includes(flow.split('=')[1]))
  assert.match(result.headers['Set-Cookie'][0], /Path=\/wego\/; HttpOnly; SameSite=Strict; Max-Age=600/)
  assert.deepEqual((await app.route('/wego/result', flow)).json, { pending: true, ...off })
  const redirect = await app.route(callback, '', { headers: { 'sec-fetch-site': 'cross-site' } })
  assert.equal(redirect.status, 303)
  assert.equal(redirect.headers.Location, '/callback')
  assert.equal(redirect.cookies.length, 0)
  const page = await app.route('/callback')
  assert.equal(page.status, 200)
  assert(!page.body.includes(state))
  assert.equal(app.calls.length, 1)
  const [exchange] = app.calls
  assert.equal(exchange.url, oauth + 'token')
  assert.equal(exchange.method, 'POST')
  assert.equal(exchange.redirect, 'error')
  assert.equal(exchange.body.get('client_id'), p.get('client_id'))
  assert.equal(exchange.body.get('redirect_uri'), p.get('redirect_uri'))
  assert.equal(exchange.body.get('code'), 'sample-secret-code')
  assert.equal(digest(exchange.body.get('code_verifier')), p.get('code_challenge'))
  assert.equal(exchange.body.get('grant_type'), 'authorization_code')
  assert.equal((await app.route('/wego/result')).status, 400)
  assert.equal((await app.route('/wego/result', 'trips_wego_flow=' + state)).status, 400)
  assert.equal((await app.route('/wego/result', flow + '; ' + flow)).status, 400)
  await app.route(callback)
  assert.equal(app.calls.length, 1)
  const claim = await app.route('/wego/result', flow)
  const expiresAt = app.now() + 3600000
  assert.deepEqual(claim.json, { connected: true, expiresAt, pending: false })
  assert.match(claim.headers['Set-Cookie'][0], /Max-Age=0/)
  assert.match(claim.headers['Set-Cookie'][1], /Path=\/; HttpOnly; SameSite=Strict/)
  const sid = claim.cookies[1]
  const req = makeRequest('/api/quotes', sid)
  assert.equal(app.wegoEnv(req).WEGO_ACCESS_TOKEN, secret)
  assert.equal(app.wegoEnv(req), app.wegoEnv(req))
  assert.equal(app.wegoEnv(makeRequest('/api/quotes', flow)), process.env)
  assert.deepEqual(app.wegoStatus(req), { connected: true, expiresAt })
  assert.deepEqual((await app.route('/wego/status', sid)).json, app.wegoStatus(req))
  assert.equal((await app.route('/wego/result', flow)).status, 400)
  assert.equal(process.env.WEGO_ACCESS_TOKEN, previous)
})

test('host, origin, method and cookie guards prevent cross-site access and callback substitution', async () => {
  const app = fixture()
  for (const options of [
    { headers: { origin: 'https://outside.example' } }, { headers: { origin: undefined } },
    { headers: { 'sec-fetch-site': 'cross-site' } }, { headers: { host: 'localhost:5173' } },
    { socket: { remoteAddress: '192.0.2.98' } }
  ]) assert.equal((await app.route('/wego/login', '', options)).status, 403)
  assert.equal((await app.route('/wego/login', '', { method: 'GET' })).status, 405)
  assert.equal((await app.route('/wego/not-found')).matched, false)
  const { callback, flow, state } = await app.login()
  await app.route(callback.replace(state, 'x'.repeat(43)))
  await app.route(callback + '&state=' + state)
  await app.route(callback, '', { socket: { localPort: 5174 }, headers: { host: '127.0.0.1:5174' } })
  assert.equal((await app.route('/wego/result', flow)).json.pending, true)
  await app.route(callback + '&code=other')
  assert.equal((await app.route('/wego/result', flow)).status, 400)
  assert.equal(app.calls.length, 0)
  const sid = await app.authorized()
  assert.equal(app.wegoEnv(makeRequest('/api/quotes', sid + '; ' + sid)), process.env)
  assert.equal(app.wegoEnv(makeRequest('/api/quotes', sid, { headers: { origin: 'https://outside.example' } })), process.env)
})

test('authorization denial, token failures and malformed replies are sanitized and never create sessions', async () => {
  const rejected = fixture()
  const { flow, state } = await rejected.login()
  await rejected.route('/callback?state=' + state + '&error=access_denied&error_description=' + secret)
  assert.match((await rejected.route('/wego/result', flow)).json.error, /cancelled/)
  assert.equal(rejected.calls.length, 0)
  for (const response of [
    () => { throw Error(secret) }, () => new Response(secret, { status: 400 }),
    () => Response.json({ ...token, expires_in: 0 }), () => Response.json({ ...token, token_type: 'Basic' }),
    () => Response.json({ ...token, access_token: 'unsafe\nvalue' }), () => Response.json({ ...token, error: secret })
  ]) {
    const app = fixture(response)
    const tx = await app.login()
    await app.route(tx.callback)
    const result = await app.route('/wego/result', tx.flow)
    assert.equal(result.status, 400)
    assert.equal(result.cookies.length, 1)
    assert.deepEqual(app.wegoStatus(makeRequest('/api/quotes', tx.flow)), off)
  }
})

test('sessions remain separate, expire, and disconnect without turning off another browser', async () => {
  const app = fixture(n => Response.json({ ...token, access_token: secret + n }))
  const sid1 = await app.authorized()
  const sid2 = await app.authorized()
  assert.notEqual(sid1, sid2)
  const one = makeRequest('/api/providers', sid1, { method: 'GET' })
  const two = makeRequest('/api/providers', sid2, { method: 'GET' })
  assert.equal(app.wegoEnv(one).WEGO_ACCESS_TOKEN, secret + '1')
  assert.equal(app.wegoEnv(two).WEGO_ACCESS_TOKEN, secret + '2')
  const logout = await app.route('/wego/logout', sid1)
  assert.deepEqual(logout.json, off)
  assert(logout.headers['Set-Cookie'].every(x => x.includes('Max-Age=0')))
  assert.equal(app.wegoEnv(one), process.env)
  assert.equal(app.wegoStatus(two).connected, true)
  app.tick(3600_000)
  assert.deepEqual(app.wegoStatus(two), off)
  assert.equal(app.wegoEnv(two), process.env)
  const tx = await app.login()
  app.tick(600_000)
  await app.route(tx.callback)
  assert.equal((await app.route('/wego/result', tx.flow)).status, 400)
  assert.equal(app.calls.length, 2)
})

test('logout during token exchange cancels the flow, blocks replay and never grants late access', async () => {
  let resolve
  const app = fixture(() => new Promise(deliver => { resolve = deliver }))
  const { callback, flow } = await app.login()
  const inFlight = app.route(callback)
  await app.route(callback)
  assert.equal(app.calls.length, 1)
  assert.equal((await app.route('/wego/result', flow)).json.pending, true)
  await app.route('/wego/logout', flow)
  assert(app.calls[0].signal.aborted)
  resolve(Response.json(token))
  await inFlight
  assert.equal((await app.route('/wego/result', flow)).status, 400)
})
