import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'

// Synthetic OIDC provider. No network, real tokens, or local registrations are used.
const local = '127.0.0.1:5173'
const issuer = 'https://auth.openai.com'
const api = 'https://api.openai.com/v1'
const scopes = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url')
function idToken(client, nonce, overrides) {
  const now = Math.floor(Date.now() / 1000)
  const body = b64({ alg: 'RS256', kid: 'test' }) + '.' + b64({
    iss: issuer, sub: 'opaque_test_subject', aud: client, iat: now, exp: now + 300,
    nonce, name: 'Travel tester', ...overrides
  })
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
}

test('local ChatGPT sign-in and plan access', async t => {
  const sandbox = mkdtempSync(join(tmpdir(), 'trips-auth-test-'))
  const cwd = process.cwd()
  const env = { TRIPS_DATA_DIR: process.env.TRIPS_DATA_DIR, TRIPS_DESKTOP: process.env.TRIPS_DESKTOP }
  delete process.env.TRIPS_DESKTOP
  delete process.env.TRIPS_DATA_DIR
  process.chdir(sandbox)
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    process.chdir(cwd)
    rmSync(sandbox, { recursive: true, force: true })
  })
  let { authRoutes, planRequest, planStatus } = await import('./siwc.mjs')
  const cookies = new Map()
  const client = 'oaiapp_test'
  let params, claims = {}, granted = scopes, refreshes = 0, exchanges = 0, calls = 0, revocations = 0
  let catalog = [], catalogs = 0, lastModel, planError
  let tokenFields = {}, providerError, refreshError, expectedAccess = 'access_test_new'
  const request = (method, url, body = '', headers = {}) => Object.assign(
    Readable.from([Buffer.from(body)]), {
      method, url, socket: { remoteAddress: '127.0.0.1', localPort: 5173 },
      headers: { host: local, origin: 'http://' + local, cookie: [...cookies].map(c => c.join('=')).join('; '), ...headers }
    })
  async function route(path, method = 'GET', body, headers) {
    const res = Object.assign(new EventEmitter(), {
      headers: {}, setHeader(k, v) { this.headers[k] = v },
      writeHead(status, h) { this.status = status; Object.assign(this.headers, h) },
      end(text) { this.body = this.headers['Content-Type']?.startsWith('text/html') ? text : text && JSON.parse(text) }
    })
    res.handled = await authRoutes(request(method, path, body, headers), res)
    for (const header of [res.headers['Set-Cookie'] || []].flat()) {
      assert.match(header, /HttpOnly; SameSite=(Lax|Strict)/)
      const [k, v] = header.split(';')[0].split('=')
      if (v) cookies.set(k,v)
      else cookies.delete(k)
    }
    return res
  }
  async function login(form = '', desktop = false) {
    const res = await route('/auth/login', 'POST', form)
    assert.equal(res.status, desktop ? 200 : 303)
    if (desktop) assert.deepEqual(Object.keys(res.body), ['authorizeURL'])
    const url = new URL(desktop ? res.body.authorizeURL : res.headers.Location)
    assert.equal(url.origin, issuer)
    assert.equal(url.pathname, '/api/accounts/authorize')
    assert.ok(!url.href.includes(cookies.get('trips_flow')))
    params = url.searchParams
    assert.equal(params.get('redirect_uri'), 'http://' + local + '/auth/callback')
    assert.equal(params.get('scope'), scopes)
    assert.equal(params.get('resource'), api)
    assert.equal(params.get('code_challenge_method'), 'S256')
    return '/auth/callback?client_id=' + client + '&code=sample&state=' + params.get('state')
  }

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error')
    if (url === issuer + '/.well-known/jwks.json') return Response.json({ keys: [jwk] })
    if (url === issuer + '/.well-known/openid-configuration') {
      return Response.json({ issuer, revocation_endpoint: issuer + '/revoke' })
    }
    if (url === issuer + '/revoke') {
      revocations++
      assert.equal(options.body.get('token_type_hint'), 'refresh_token')
      assert.equal(options.body.get('client_id'), client)
      assert.equal(options.body.get('token'), 'refresh_test_rotated')
      return new Response(null, { status: 200 })
    }
    if (url === issuer + '/api/accounts/oauth/token') {
      const form = options.body
      assert.equal(form.get('client_id'), client)
      assert.equal(form.get('resource'), api)
      if (form.get('grant_type') === 'authorization_code') {
        exchanges++
        assert.equal(form.get('redirect_uri'), params.get('redirect_uri'))
        assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), params.get('code_challenge'))
        if (providerError) throw Error(providerError)
        return Response.json({
          id_token: idToken(client, params.get('nonce'), claims), expires_in: 15,
          token_type: 'bearer', access_token: 'access_test', refresh_token: 'refresh_test', scope: granted, ...tokenFields
        })
      }
      assert.equal(form.get('grant_type'), 'refresh_token')
      assert.equal(form.get('refresh_token'), 'refresh_test')
      refreshes++
      if (refreshError) return Response.json({ error: refreshError }, { status: 400 })
      return Response.json({
        access_token: 'access_test_new', refresh_token: 'refresh_test_rotated', token_type: 'Bearer',
        expires_in: 3600, scope: granted
      })
    }
    if (url === api + '/models') {
      catalogs++
      assert.equal(options.headers.Authorization, 'Bearer ' + expectedAccess)
      if (planError) return Response.json({ detail: 'Synthetic upstream diagnostic' }, { status: planError })
      return Response.json({ models: catalog })
    }
    if (url === api + '/responses') {
      calls++
      assert.equal(options.headers.Authorization, 'Bearer ' + expectedAccess)
      const data = JSON.parse(options.body)
      lastModel = data.model
      assert.deepEqual(data.input, [{ role: 'user', content: 'Compare travel options' }])
      assert.equal(data.store, false)
      assert.equal(data.stream, true)
      assert.equal(data.temperature, undefined)
      if (planError) return Response.json({ detail: 'Synthetic upstream diagnostic' }, { status: planError })
      return new Response('data: {"type":"response.completed"}\n\n')
    }
    assert.fail('Unexpected request')
  })

  await t.test('limits auth routes to the loopback origin and explicit methods', async () => {
    assert.equal((await route('/')).handled, false)
    assert.equal((await route('/auth/login')).status, 405)
    assert.equal((await route('/auth/login', 'POST', '', { origin: 'https://other.example' })).status, 403)
    assert.equal((await route('/auth/status', 'GET', '', { host: 'other.example' })).status, 403)
    assert.equal((await route('/auth/status')).body.signedIn, false)
    assert.equal((await route('/auth/status')).body.desktop, false)
    assert.equal((await route('/auth/desktop-result', 'POST')).status, 404)
    assert.equal(planStatus(request('POST', '/api/search')), false)
    assert.equal((await planRequest(request('POST', '/api/search'), {})).status, 401)
  })

  await t.test('rejects invalid state, cancellation and callback replay without exchanging a code', async () => {
    const path = await login()
    assert.equal(params.get('client_id'), 'dynamic_agent_client')
    assert.equal(params.get('agent_name_hint'), 'Trips')
    assert.equal((await route(path + 'bad')).headers.Location, '/?auth=failed&reason=expired')
    assert.equal((await route(path, 'GET', '', { cookie: '' })).headers.Location, '/?auth=failed&reason=expired')
    assert.equal((await route(path + '&state=another')).headers.Location, '/?auth=failed&reason=expired')
    assert.equal((await route(path + '&error=access_denied')).headers.Location, '/?auth=cancelled')
    assert.equal((await route(path)).headers.Location, '/?auth=failed&reason=expired')
    assert.equal(exchanges, 0)
  })

  await t.test('verifies signed identity claims and disallows client substitution', async () => {
    for (claims of [{ nonce: 'wrong' }, { exp: 1 }, { aud: 'other' }, { iss: 'other' }]) {
      assert.equal((await route(await login())).headers.Location, '/?auth=failed&reason=verification')
    }
    assert.equal((await route('/auth/status')).body.signedIn, false)
    claims = {}
    granted = 'openid profile email'
    assert.equal((await route(await login())).headers.Location, '/?auth=identity')
    const status = (await route('/auth/status')).body
    assert.equal(status.signedIn, true)
    assert.equal(status.planEnabled, false)
    assert.equal(planStatus(request('POST', '/api/search')), false)
    assert.equal((await planRequest(request('POST', '/api/search'), {})).status, 403)
    assert.equal(calls, 0)
    const path = await login()
    assert.equal(params.get('client_id'), client)
    assert.equal((await route(path.replace(client, 'other'))).headers.Location, '/?auth=failed&reason=account')
    assert.equal((await route('/auth/status')).body.activeId, status.activeId)
  })

  await t.test('keeps standalone tokens and the reusable registration in memory', async () => {
    const host = params.get('ext_agent_host_id')
    granted = scopes
    const path = await login('consent=yes')
    assert.equal(params.get('prompt'), 'consent')
    assert.equal(params.get('ext_agent_host_id'), host)
    assert.equal((await route(path)).headers.Location, '/?auth=welcome')
    const status = await route('/auth/status')
    assert.equal(status.body.planEnabled, true)
    assert.equal(planStatus(request('POST', '/api/search')), true)
    assert.equal(planStatus(request('POST', '/api/search', '', { origin: 'https://other.example' })), false)
    assert.equal(status.body.name, 'Travel tester')
    assert.equal(status.body.accounts.length, 1)
    assert.equal(existsSync(join(sandbox, '.trips-auth')), false)
    assert.doesNotMatch(JSON.stringify(status.body), /oaiapp_test|refresh_test|access_test|token/)
    claims = { sub: 'other' }
    assert.equal((await route(await login())).headers.Location, '/?auth=failed&reason=account')
    claims = {}
    assert.equal((await route(await login())).headers.Location, '/?auth=connected')
  })

  await t.test('serializes refresh and streams Responses using a specified model', async () => {
    const send = () => planRequest(request('POST', '/api/search'), { model: 'test', input: 'Compare travel options', temperature: 0.1 })
    const answers = await Promise.all([send(), send()])
    assert.equal(refreshes, 1)
    assert.equal(calls, 2)
    for (const answer of answers) assert.match(await answer.text(), /response.completed/)
    assert.equal(catalogs, 0)
    assert.equal(lastModel, 'test')
  })

  await t.test('picks an eligible visible model or stops before making a Responses request', async () => {
    const send = () => planRequest(request('POST', '/api/search'), { input: 'Compare travel options' })
    catalog = [{ slug: 'gpt-6-astra', visibility: 'hidden' }]
    assert.equal((await send()).status, 403)
    assert.equal(calls, 2)
    catalog.push({ slug: 'gpt-6.2-sol', visibility: 'list' }, { slug: 'gpt-6.10-sol', visibility: 'list' })
    assert.equal((await send()).status, 200)
    assert.equal(lastModel, 'gpt-6.10-sol')
    catalog[0].visibility = 'list'
    assert.equal((await send()).status, 200)
    assert.equal(lastModel, 'gpt-6-astra')
    assert.equal(catalogs, 3)
    catalog = [{ slug: 'gpt-5.4', visibility: 'list' }]
    assert.equal((await send()).status, 200)
    assert.equal(lastModel, 'gpt-5.4')
  })

  await t.test('sign-out revokes the latest refresh token and prevents further inference', async () => {
    assert.equal((await route('/auth/logout', 'POST')).body.revoked, true)
    assert.equal(revocations, 1)
    assert.equal((await route('/auth/status')).body.signedIn, false)
    assert.equal(planStatus(request('POST', '/api/search')), false)
    assert.equal((await planRequest(request('POST', '/api/search'), {})).status, 401)
  })

  const send = () => planRequest(request('POST', '/api/search'), { model: 'test', input: 'Compare travel options' })
  await t.test('reports access expiry without discarding the last seconds of a non-renewable grant', async t => {
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    tokenFields = { refresh_token: undefined }
    expectedAccess = 'access_test'
    assert.equal((await route(await login())).headers.Location, '/?auth=connected')
    assert.equal((await route('/auth/status')).body.expiresAt, now + 15_000)
    const attempts = refreshes
    assert.equal((await send()).status, 200)
    assert.equal(refreshes, attempts)
    Date.now.mock.mockImplementation(() => now + 15_001)
    assert.equal(planStatus(request('POST', '/api/search')), false)
    assert.equal((await route('/auth/status')).body.planEnabled, false)
    assert.equal((await route('/auth/status')).body.signedIn, false)
    assert.equal((await send()).status, 401)
  })

  await t.test('waits for refresh eligibility and distinguishes failed renewal from a revoked grant', async t => {
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    tokenFields = { earliest_refresh_at: Math.ceil(now / 1000) + 10 }
    const attempts = refreshes
    await route(await login())
    assert.equal((await send()).status, 200)
    assert.equal(refreshes, attempts)
    Date.now.mock.mockImplementation(() => now + 12_000)
    refreshError = 'temporarily_unavailable'
    assert.equal((await send()).status, 503)
    assert.equal((await route('/auth/status')).body.signedIn, true)
    refreshError = 'invalid_grant'
    assert.equal((await send()).status, 401)
    assert.equal((await route('/auth/status')).body.signedIn, false)
    refreshError = null
    tokenFields = {}
  })

  await t.test('returns safe failure reasons and retains the saved client on reauthorization', async () => {
    providerError = 'network disruption including private diagnostic text'
    assert.equal((await route(await login())).headers.Location, '/?auth=failed&reason=network')
    providerError = null
    tokenFields = { expires_in: 0 }
    assert.equal((await route(await login())).headers.Location, '/?auth=failed&reason=verification')
    tokenFields = {}
    const path = await login()
    assert.equal(params.has('agent_name_hint'), false)
    assert.equal((await route(path.replace('client_id=' + client + '&', ''))).headers.Location, '/?auth=connected')
  })

  await t.test('a rejected plan credential pauses research without turning temporary failures into sign-outs', async () => {
    tokenFields = { expires_in: 3600 }
    for (const requestPlan of [send, () => planRequest(request('POST', '/api/search'), { input: 'Compare travel options' })]) {
      await route(await login())
      planError = 503
      assert.equal((await requestPlan()).status, 503)
      assert.equal((await route('/auth/status')).body.planEnabled, true)
      planError = 401
      assert.equal((await requestPlan()).status, 401)
      const status = await route('/auth/status')
      assert.equal(status.body.signedIn, true)
      assert.equal(status.body.planEnabled, false)
      assert.equal(planStatus(request('POST', '/api/search')), false)
      assert.equal((await requestPlan()).status, 403)
    }
    planError = undefined
    tokenFields = {}
  })

  // A distinct module instance emulates a new desktop process with a private
  // application-support directory. The browser never receives app cookies.
  cookies.clear()
  process.env.TRIPS_DATA_DIR = join(sandbox, 'Desktop')
  process.env.TRIPS_DESKTOP = '1'
  const { configureRegistrationKey } = await import('./registration-store.mjs')
  const key = randomBytes(32)
  configureRegistrationKey(key)
  key.fill(0)
  const desktop = await import('./siwc.mjs?desktop')
  authRoutes = desktop.authRoutes
  planStatus = desktop.planStatus
  planRequest = desktop.planRequest
  const browser = path => route(path, 'GET', '', { cookie: '', origin: undefined })
  const poll = headers => route('/auth/desktop-result', 'POST', '', headers)
  const expired = { status: 'failed', reason: 'expired' }

  await t.test('uses separate browser and app cookie jars and a one-time desktop claim', async () => {
    const before = await route('/auth/status')
    assert.equal(before.body.desktop, true)
    assert.equal(before.body.pending, false)
    assert.equal(before.body.accounts.length, 0)
    assert.equal((await route('/auth/desktop-result')).status, 405)
    const path = await login('', true)
    assert.equal(params.get('client_id'), 'dynamic_agent_client')
    const flow = cookies.get('trips_flow')
    assert.notEqual(flow, params.get('state'))
    assert.equal((await route('/auth/status')).body.pending, true)
    assert.equal((await poll({ origin: undefined })).status, 403)
    assert.equal((await poll({ origin: 'https://other.example' })).status, 403)
    assert.deepEqual((await poll()).body, { status: 'pending' })
    assert.equal((await browser(path + 'invalid')).headers.Location, '/auth/callback?done=failed')
    const count = exchanges
    const [result, replay] = await Promise.all([browser(path), browser(path)])
    assert.equal(exchanges, count + 1)
    assert.equal(replay.headers.Location, '/auth/callback?done=failed')
    assert.equal(result.headers.Location, '/auth/callback?done=ok')
    assert.equal(result.status, 303)
    assert.deepEqual(result.headers['Set-Cookie'], [])
    const page = await browser(result.headers.Location)
    assert.match(page.body, /Return to Trips/)
    assert.doesNotMatch(page.body, /access_test|refresh_test|oaiapp_test|opaque_test_subject|Travel tester|sample/)
    assert.equal(page.headers['Cache-Control'], 'no-store')
    assert.deepEqual((await poll({ cookie: '' })).body, expired)
    assert.deepEqual((await poll({ cookie: 'trips_flow=' + params.get('state') })).body, expired)
    assert.equal((await route('/auth/status')).body.signedIn, false)
    assert.equal((await route('/auth/status')).body.accounts.length, 0)
    assert.deepEqual((await poll()).body, { status: 'welcome' })
    assert.ok(cookies.has('trips_sid'))
    assert.ok(!cookies.has('trips_flow'))
    assert.deepEqual((await poll({ cookie: 'trips_flow=' + flow })).body, expired)
    const active = (await route('/auth/status')).body
    assert.equal(active.pending, false)
    assert.equal(active.planEnabled, true)
    assert.equal(active.name, 'Travel tester')
    assert.equal(planStatus(request('POST', '/api/search')), true)
    assert.equal((await browser('/auth/status')).body.signedIn, false)
    assert.equal(existsSync(join(process.env.TRIPS_DATA_DIR, 'registrations.json')), false)
    const file = join(process.env.TRIPS_DATA_DIR, 'registrations.enc')
    assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.doesNotMatch(readFileSync(file, 'utf8'), /opaque_test_subject|Travel tester|refresh_test|access_test|token|oaiapp_test|urn:uuid:/)
  })

  await t.test('cancelling the pending desktop flow rejects a late callback without ending the session', async () => {
    const sid = cookies.get('trips_sid')
    const late = await login('',true)
    assert.equal((await route('/auth/cancel')).status,405)
    assert.equal((await route('/auth/cancel','POST','',{origin:'https://other.example'})).status,403)
    assert.deepEqual((await route('/auth/cancel','POST')).body,{status:'cancelled'})
    assert.equal((await route('/auth/status')).body.pending,false)
    assert.equal((await browser(late)).headers.Location,'/auth/callback?done=failed')
    assert.equal(cookies.get('trips_sid'),sid)
    assert.deepEqual((await poll()).body,expired)
  })

  await t.test('keeps the active desktop session through cancelled, rejected and superseded attempts', async () => {
    const sid = cookies.get('trips_sid')
    const cancelled = await login('', true)
    assert.equal((await browser(cancelled + '&error=access_denied')).headers.Location, '/auth/callback?done=cancelled')
    assert.deepEqual((await poll()).body, { status: 'cancelled' })
    claims = { nonce: 'wrong' }
    assert.equal((await browser(await login('', true))).headers.Location, '/auth/callback?done=failed')
    assert.deepEqual((await poll()).body, { status: 'failed', reason: 'verification' })
    claims = {}
    const superseded = await login('', true)
    const current = await login('', true)
    assert.equal((await browser(superseded)).headers.Location, '/auth/callback?done=failed')
    assert.deepEqual((await poll()).body, { status: 'pending' })
    granted = 'openid profile email'
    await browser(current)
    assert.equal(cookies.get('trips_sid'), sid)
    assert.equal((await route('/auth/status')).body.planEnabled, true)
    assert.deepEqual((await poll()).body, { status: 'identity' })
    assert.notEqual(cookies.get('trips_sid'), sid)
    assert.equal((await route('/auth/status')).body.planEnabled, false)
    assert.equal((await send()).status, 403)
    granted = scopes
  })

  await t.test('expires unclaimed results and pending logins and blocks handoff after logout', async t => {
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    await browser(await login('', true))
    Date.now.mock.mockImplementation(() => now + 120_001)
    assert.deepEqual((await poll()).body, expired)
    const late = await login('', true)
    Date.now.mock.mockImplementation(() => now + 720_002)
    assert.equal((await browser(late)).headers.Location, '/auth/callback?done=failed')
    assert.deepEqual((await poll()).body, expired)
    tokenFields = { refresh_token: undefined }
    await browser(await login('', true))
    await poll()
    const abandoned = await login('', true)
    await route('/auth/logout', 'POST')
    assert.equal((await browser(abandoned)).headers.Location, '/auth/callback?done=failed')
    assert.deepEqual((await poll()).body, expired)
    assert.equal((await route('/auth/status')).body.signedIn, false)
  })

  await t.test('desktop handoff authenticates plan research beyond the old daily ceiling', async () => {
    const { createHandler } = await import('./server.mjs')
    const { configureDesktopToken } = await import('./desktop-token.mjs')
    const token = randomBytes(32).toString('hex')
    configureDesktopToken(token)
    cookies.set('trips_desktop', token)
    tokenFields = { expires_in: 3600 }
    authRoutes = await createHandler({
      authRoutes: desktop.authRoutes, planStatus: desktop.planStatus,
      research: async (req, body, signal) => {
        const response = await planRequest(req, { model: 'test', input: body.input }, signal)
        return { ok: response.ok && (await response.text()).includes('response.completed') }
      }
    })
    const ask = () => route('/api/research', 'POST', JSON.stringify({ input: 'Compare travel options' }),
      { 'content-type': 'application/json' })
    const path = await login('', true)
    for (let i = 0; i < 6; i++) assert.deepEqual((await poll()).body, { status: 'pending' })
    const callback = await route(path, 'GET', '', { origin: undefined, cookie: '', 'sec-fetch-site': 'cross-site' })
    assert.equal(callback.headers.Location, '/auth/callback?done=ok')
    assert.equal((await ask()).status, 401)
    assert.deepEqual((await poll()).body, { status: 'connected' })
    const count = calls
    for (let i = 0; i < 32; i++) assert.deepEqual((await ask()).body, { ok: true })
    assert.equal(calls, count + 32)
    for (let i = 0; i < 6; i++) await login('', true)
    await route('/auth/logout', 'POST')
    assert.equal((await ask()).status, 401)
    assert.equal(calls, count + 32)
  })
})
