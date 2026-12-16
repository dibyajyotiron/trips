import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { createHandler, prepareRegistrationDirectory } from './server.mjs'

const origin = 'http://127.0.0.1:5173'
// No listening port, network service, OAuth credentials, or user data needed.
async function fixture(t, overrides = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'trips-http-test-'))
  const state = join(temp, 'state')
  const publicDir = join(temp, 'public')
  const files = join(publicDir, 'explore')
  mkdirSync(files, { recursive: true })
  writeFileSync(join(files, 'index.html'), '<html>Trips</html>')
  writeFileSync(join(files, 'trips.js'), '/* application */')
  prepareRegistrationDirectory(state)
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const ctx = { state, files, calls: 0 }
  const handle = await createHandler({
    publicDir,
    authRoutes: () => false, planStatus: () => true,
    research: async (req, body, signal) => {
      ctx.calls++
      assert.equal(signal.aborted, false)
      assert.equal(body.origin, 'CCU')
      return { destinations: ['Singapore'] }
    },
    ...overrides
  })
  ctx.hit = async ({ url = '/api/research', method = 'POST', headers = {}, peer = '127.0.0.1',
    chunks = ['{"origin":"CCU"}'] } = {}) => {
    const req = Readable.from(chunks.map(chunk => Buffer.from(chunk)))
    Object.assign(req, {
      method, url, socket: { localPort: 5173, remoteAddress: peer },
      headers: { host: '127.0.0.1:5173', origin, 'content-type': 'application/json', ...headers }
    })
    const res = new EventEmitter()
    res.headers = {}
    res.setHeader = (name, value) => { res.headers[name.toLowerCase()] = value }
    res.writeHead = (code, pairs = {}) => {
      res.status = code
      res.headersSent = true
      for (const [name, value] of Object.entries(pairs)) res.setHeader(name, value)
    }
    res.end = data => {
      res.body = data?.toString() || ''
      res.emit('close')
    }
    await handle(req, res)
    return res
  }
  return ctx
}

test('registration directory stays private and requires no database', async t => {
  const { state } = await fixture(t)
  assert.equal(lstatSync(state).mode & 0o777, 0o700)
  assert.deepEqual(readdirSync(state), [])
  const alias = join(state, 'alias')
  symlinkSync(state, alias)
  assert.throws(() => prepareRegistrationDirectory(alias))
  chmodSync(state, 0o755)
  assert.throws(() => prepareRegistrationDirectory(state))
})

test('only public Explore assets, no traversal, hidden paths, auth files or symbolic links', async t => {
  const { hit, files, state } = await fixture(t)
  const home = await hit({ method: 'GET', url: '/?auth=welcome' })
  assert.equal(home.status, 200)
  assert.match(home.body, /Trips/)
  assert.match(home.headers['content-security-policy'], /form-action 'self' https:\/\/auth\.openai\.com/)
  assert.match(home.headers['content-security-policy'], /script-src 'self';/)
  assert.equal(home.headers['referrer-policy'], 'same-origin')
  assert.match(home.headers['cache-control'], /no-store/)
  assert.equal(home.headers['x-content-type-options'], 'nosniff')
  const asset = await hit({ method: 'HEAD', url: '/explore/trips.js?v=1' })
  assert.equal(asset.status, 200)
  assert.match(asset.headers['content-type'], /javascript/)
  assert.equal(asset.body, '')
  writeFileSync(join(state, 'registrations.json'), 'private')
  symlinkSync(join(state, 'registrations.json'), join(files, 'keys.js'))
  symlinkSync(files, join(files, 'sub'))
  writeFileSync(join(files, '.hidden.js'), 'private')
  for (const url of ['/explore/keys.js', '/explore/sub/trips.js', '/explore/.hidden.js',
    '/explore/../explore/trips.js', '/explore/%2e%2e/explore/trips.js', '//explore/trips.js',
    '/explore/../../.dev.vars', '/.trips-auth/registrations.json', '/explorer/server.mjs',
    '/.dev.vars', '/public/explore/index.html', '/explore\\trips.js', '/explore//trips.js']) {
    assert.equal((await hit({ method: 'GET', url })).status, 404, url)
  }
  assert.equal((await hit({ method: 'POST', url: '/' })).status, 405)
})

test('only exact loopback, same-origin JSON POST, and bounded input can reach research', async t => {
  const ctx = await fixture(t)
  for (const headers of [{ host: 'localhost:5173' }, { host: '127.0.0.1:9999' }, { origin: undefined },
    { origin: 'https://attacker.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await ctx.hit({ headers })).status, 403)
  }
  assert.equal((await ctx.hit({ peer: '192.0.2.9', headers: { 'cf-connecting-ip': '127.0.0.1' } })).status, 403)
  assert.equal((await ctx.hit({ headers: { 'content-type': 'text/plain' } })).status, 415)
  assert.equal((await ctx.hit({ method: 'GET' })).status, 405)
  assert.equal((await ctx.hit({ chunks: ['{...]'] })).status, 400)
  assert.equal((await ctx.hit({ chunks: ['[]'] })).status, 400)
  assert.equal((await ctx.hit({ chunks: ['a'.repeat(99_999), 'bb'] })).status, 413)
  assert.equal((await ctx.hit({ headers: { 'content-length': '100001' } })).status, 413)
  assert.equal(ctx.calls, 0)
})

test('callback passes through, writes require exact Origin, no plan consumes no assistant starts', async t => {
  const ctx = await fixture(t, {
    planStatus: () => false,
    authRoutes: (req, res) => {
      assert.equal(req.url, '/auth/callback?code=mock')
      res.writeHead(303)
      res.end()
      return true
    }
  })
  assert.equal((await ctx.hit({ method: 'GET', url: '/auth/callback?code=mock',
    headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } })).status, 303)
  assert.equal((await ctx.hit({ url: '/auth/login', headers: { origin: undefined } })).status, 403)
  assert.equal((await ctx.hit({ url: '/auth/a/../login' })).status, 404)
  assert.equal((await ctx.hit({ url: '/auth/status', method: 'GET', headers: { origin: 'https://example.org' } })).status, 403)
  assert.equal((await ctx.hit()).status, 401)
  assert.equal(ctx.calls, 0)
})

test('authenticated research ignores old local data and creates no counters or quota cookies', async t => {
  const { state, hit } = await fixture(t)
  const legacy = join(state, 'explorer.sqlite')
  writeFileSync(legacy, 'old build data', { mode: 0o600 })
  prepareRegistrationDirectory(state)
  const result = await hit({headers:{cookie:'trips_quota='+'f'.repeat(64)}})
  assert.equal(result.status, 200)
  assert.equal(result.headers['set-cookie'], undefined)
  assert.deepEqual(JSON.parse(result.body).destinations, ['Singapore'])
  assert.equal(readFileSync(legacy,'utf8'), 'old build data')
  assert.deepEqual(readdirSync(state), ['explorer.sqlite'])
  assert.equal((await hit({ url: '/api/usage', method: 'GET' })).status, 404)
})

test('authorized requests can exceed former per-minute, session, daily, site and general API counters', async t => {
  const ctx = await fixture(t)
  for (let i=0; i<2001; i++) {
    const res = await ctx.hit()
    assert.equal(res.status,200)
    assert.equal(res.headers['retry-after'],undefined)
  }
  assert.equal(ctx.calls,2001)
  assert.deepEqual(readdirSync(ctx.state),[])
})

test('ChatGPT can still reject a request and provide a safe retry time without a local lockout', async t => {
  let attempts = 0
  const ctx = await fixture(t, { research: async () => {
    attempts++
    if(attempts===3) return { destinations: [] }
    throw Object.assign(Error('private diagnostic'), {
      status:429, publicMessage:'ChatGPT has reached its usage limit.',
      retryAfter:attempts===1 ? 72 : '1\r\nX-Unsafe: 1'
    })
  } })
  const limited=await ctx.hit()
  assert.equal(limited.status,429)
  assert.equal(limited.headers['retry-after'],'72')
  assert.deepEqual(JSON.parse(limited.body),{error:'ChatGPT has reached its usage limit.'})
  assert.equal(attempts,1)
  assert.equal((await ctx.hit()).headers['retry-after'],undefined)
  assert.equal((await ctx.hit()).status,200)
  assert.equal(attempts,3)
})

test('private error messages stay private', async t => {
  const ctx = await fixture(t, { research: async () => { throw Error('private upstream details') } })
  const failed = await ctx.hit()
  assert.equal(failed.status, 503)
  assert.doesNotMatch(failed.body, /private upstream/)
  const safe = await fixture(t, { research: async () => {
    throw Object.assign(Error('secret'), { status: 422, publicMessage: 'Please check the date.' })
  } })
  const result = await safe.hit()
  assert.equal(result.status, 422)
  assert.deepEqual(JSON.parse(result.body), { error: 'Please check the date.' })
})

test('map lookups are same-origin and independent of plan sign-in', async t=>{
 let requests=0
 const {hit}=await fixture(t,{planStatus:()=>false,providerStatus:()=>[{id:'google',configured:false}],comparePrices:async input=>{requests++;return {quotes:[],sources:[],links:[]}}})
 const url='/api/quotes'
 assert.equal((await hit({url,headers:{origin:'https://outside.example'}})).status,403)
 assert.equal((await hit({url,method:'GET'})).status,405)
 for(let i=0;i<7;i++)assert.equal((await hit({url})).status,200)
 assert.equal(requests,7)
 assert.equal((await hit({})).status,401)
 assert.equal(JSON.parse((await hit({url:'/api/providers',method:'GET'})).body).providers[0].configured,false)
})

test('Wego handles browser callbacks and protects origin independently of ChatGPT',async t=>{
 const {createWego}=await import('./wego.mjs')
 const {wegoStatus,wegoRoutes}=createWego()
 const {hit}=await fixture(t,{wegoRoutes,wegoStatus})
 const url='/wego/login'
 const forged=await hit({url,headers:{origin:'https://other.example'}})
 assert.equal(forged.status,403)
 const response=await hit({url})
 const visit=new URL(JSON.parse(response.body).authorizeURL)
 assert.equal(visit.origin,'https://auth.wego.com')
 assert.equal(visit.searchParams.get('redirect_uri'),origin+'/callback')
 const callback=await hit({url:'/callback?error=access_denied&state='+visit.searchParams.get('state'),method:'GET',headers:{origin:undefined,'sec-fetch-site':'cross-site'}})
 assert.equal(callback.status,303)
 const landing=await hit({url:'/callback',method:'GET'})
 assert.equal(landing.status,200)
 assert.ok(!landing.body.includes(visit.searchParams.get('state')))
 const cookie=response.headers['set-cookie'][0].split(';')[0]
 assert.equal((await hit({url:'/wego/result',headers:{cookie}})).status,400)
 for(let i=0;i<5;i++)assert.equal((await hit({url})).status,200)
 assert.equal((await hit({url:'/api/providers',method:'GET'})).status,200)
})

test('photo previews reject cross-site requests and do not use ChatGPT',async t=>{
 const {hit}=await fixture(t)
 const url='/api/photo'
 assert.equal((await hit({url,method:'GET'})).status,405)
 assert.equal((await hit({url,headers:{origin:'https://outside.example'}})).status,403)
 // Non-location inputs never start network requests.
 for(let i=0;i<41;i++)assert.equal((await hit({url})).status,200)
 assert.equal((await hit()).status,200)
})

test('desktop binds local routes to one private WebKit session, with exact callback and migration exceptions', async t => {
  const previous = process.env.TRIPS_DESKTOP
  t.after(() => {
    if (previous === undefined) delete process.env.TRIPS_DESKTOP
    else process.env.TRIPS_DESKTOP = previous
  })
  delete process.env.TRIPS_DESKTOP
  const standard = await fixture(t)
  process.env.TRIPS_DESKTOP = '1'
  const { configureDesktopToken } = await import('./desktop-token.mjs')
  const callback = (req, res) => {
    res.writeHead(303)
    res.end()
    return true
  }
  const { hit } = await fixture(t, { authRoutes: callback, wegoRoutes: callback })
  const token = randomBytes(32).toString('hex')
  const cookie = 'trips_desktop=' + token
  assert.equal((await hit({ headers: { cookie } })).status, 403)
  for (const bad of [null, '', token.slice(2), 'z'.repeat(64), 'A'.repeat(64)]) {
    assert.throws(() => configureDesktopToken(bad))
  }
  configureDesktopToken(token)
  assert.throws(() => configureDesktopToken(token))

  for (const url of ['/', '/explore/trips.js', '/auth/status', '/auth/desktop-result', '/wego/status',
    '/api/providers', '/api/photo', '/api/quotes', '/api/research', '/private-migration/', '/private-migration?extra=1',
    '/auth/callback/', '/callback/../api/research', '/auth/%63allback', '/callback-extra']) {
    assert.equal((await hit({ method: 'GET', url })).status, 403, url)
  }
  for (const bad of [undefined, 'trips_desktop=', 'a' + cookie, cookie + '; ' + cookie,
    cookie + 'a', 'trips_desktop=' + randomBytes(32).toString('hex'), 'trips_desktop=' + 'x'.repeat(64)]) {
    assert.equal((await hit({ headers: { cookie: bad } })).status, 403)
  }
  for (const url of ['/auth/callback', '/callback', '/private-migration']) {
    for (const method of ['HEAD', 'POST']) assert.equal((await hit({ method, url })).status, 403)
    assert.equal((await hit({ method: 'GET', url, peer: '192.0.2.5' })).status, 403)
    assert.equal((await hit({ method: 'GET', url, headers: { host: 'localhost:5173' } })).status, 403)
    if (url !== '/private-migration') {
      assert.equal((await hit({ method: 'GET', url: url + '?code=fake',
        headers: { origin: undefined, 'sec-fetch-site': 'cross-site' } })).status, 303)
    }
  }
  const blank = await hit({ method: 'GET', url: '/private-migration' })
  assert.equal(blank.status, 200)
  assert.match(blank.headers['content-type'], /^text\/html/)
  assert.match(blank.headers['content-security-policy'], /default-src 'none'/)
  assert.equal(blank.headers['cache-control'], 'private, no-store')
  assert.equal(blank.headers['set-cookie'], undefined)
  assert.equal(blank.body, '<!doctype html><html><head></head><body></body></html>')

  assert.equal((await hit({ headers: { cookie: 'other=1; ' + cookie + '; more=2' } })).status, 200)
  assert.equal((await hit({ method: 'GET', url: '/', headers: { cookie } })).status, 200)
  assert.equal((await hit({ headers: { cookie, origin: 'https://outside.example' } })).status, 403)
  assert.equal((await standard.hit()).status, 200)
  assert.equal((await standard.hit({ method: 'GET', url: '/private-migration' })).status, 404)
})

test('Flights endpoints keep supplier and plan authentication separate and reject outside callers', async t => {
 const seen=[]
 const flights='/api/flights', web=flights+'/research'
 const {hit}=await fixture(t,{
  planStatus:req=>req.headers['x-plan']==='yes',
  publicPrices:(body,signal)=>{seen.push(['public',body.origin,signal.aborted]);return {quotes:[]}},
  flightPrices:(body,signal)=>{seen.push(['price',body.origin,signal.aborted]);return {quotes:[]}},
  flightResearch:(req,body,signal)=>{seen.push(['web',body.origin,signal.aborted]);return {quotes:[]}}
 })
 for(const url of [flights,web,flights+'/public']){
  assert.equal((await hit({url,method:'GET'})).status,405)
  assert.equal((await hit({url,headers:{origin:'https://example.org'}})).status,403)
 }
 assert.equal((await hit({url:web})).status,401)
 assert.equal((await hit({url:flights+'/public'})).status,200)
 const quote=await hit({url:flights})
 assert.equal(quote.status,200)
 assert.match(quote.headers['Cache-Control'.toLowerCase()],/no-store/)
 assert.equal((await hit({url:web,headers:{'x-plan':'yes'}})).status,200)
 assert.deepEqual(seen,[['public','CCU',false],['price','CCU',false],['web','CCU',false]])
})
