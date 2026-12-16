// Trips Explorer's loopback-only companion. Start from the project folder:
// node --experimental-strip-types explorer/server.mjs
import { lookupPhoto } from './media.mjs'
import { authorizedDesktopCookie } from './desktop-token.mjs'
import { lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const MAX_BODY = 100_000
const host = '127.0.0.1'
const mime = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon'
}))
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff'
}
const csp = [
  "default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://images.unsplash.com", "font-src 'self' data: blob:",
  "connect-src 'self'", "manifest-src 'self'", "worker-src 'self' blob:",
  "form-action 'self' https://auth.openai.com https://chatgpt.com"
].join('; ')

// This directory belongs to the local OAuth registration. Older builds kept
// a local counter database here. Leave existing files untouched on upgrade.
export function prepareRegistrationDirectory(directory) {
  mkdirSync(directory, { mode: 0o700, recursive: true })
  const info = lstatSync(directory)
  if (!info.isDirectory() || (info.mode & 0o077) ||
      (typeof process.getuid === 'function' && info.uid !== process.getuid())) {
    throw Error('An owner-only registration directory is required.')
  }
}

function fail(status, publicMessage) {
  throw Object.assign(new Error(publicMessage), { status, publicMessage })
}
function send(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(body)
}

function serve(publicDir, path, req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Method not allowed.')
  // Check the raw path: disallow percent escapes, dot segments, and symlinks
  // in every component. Never serve the project root or the OAuth directory.
  if (path === '/' || path === '/explore/') path = '/explore/index.html'
  const type = mime.get(extname(path))
  if (!type || !/^\/explore\/(?:[a-zA-Z0-9_][\w.-]*\/)*[a-zA-Z0-9_][\w.-]*$/.test(path)) {
    fail(404, 'Not found.')
  }
  let data
  try {
    let file = publicDir
    if (!lstatSync(file).isDirectory()) fail(404)
    for (const part of path.slice(1).split('/')) {
      file = join(file, part)
      if (lstatSync(file).isSymbolicLink()) fail(404)
    }
    if (!lstatSync(file).isFile()) fail(404)
    data = readFileSync(file)
  } catch { fail(404, 'Not found.') }
  // The same-origin HTML form must retain its Origin on POST /auth/login.
  // Suppress third-party referrers and keep no-referrer on callback/API responses.
  if (type.startsWith('text/html')) res.setHeader('Referrer-Policy', 'same-origin')
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length })
  res.end(req.method === 'HEAD' ? undefined : data)
}

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'Send JSON to this endpoint.')
  }
  if (Number(req.headers['content-length']) > MAX_BODY) fail(413, 'This request is too large.')
  const chunks = []
  let size = 0
  const deadline = Date.now() + 10_000
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    if (Date.now() > deadline) fail(408, 'The request took too long.')
    if ((size += part.length) > MAX_BODY) fail(413, 'This request is too large.')
    chunks.push(part)
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { fail(400, 'Invalid JSON.') }
  if (body === null || Array.isArray(body) || typeof body !== 'object') fail(400, 'Expected a JSON object.')
  return body
}

export async function createHandler({ authRoutes, planStatus, research, comparePrices, flightPrices, publicPrices, flightResearch, providerStatus = () => [],
  wegoRoutes, wegoStatus = () => ({connected:false}), project = root, publicDir = join(project, 'public') }) {
  const desktop = process.env.TRIPS_DESKTOP === '1'
  return async function handle(req, res) {
    for (const [name, value] of Object.entries(privateHeaders)) res.setHeader(name, value)
    res.setHeader('Content-Security-Policy', csp)
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    try {
      const address = host + ':' + req.socket.localPort
      const origin = 'http://' + address
      const peer = req.socket.remoteAddress
      if (peer !== host || req.headers.host !== address) fail(403, 'Use the local Trips address.')
      const path = req.url.split('?')[0]
      if (desktop) {
        // The system browser must be able to return OAuth results without the
        // app's cookie. The migration WebView also needs a blank same-origin page.
        if (req.method === 'GET' && req.url === '/private-migration') {
          res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          res.end('<!doctype html><html><head></head><body></body></html>')
          return
        }
        const callback = req.method === 'GET' && (path === '/auth/callback' || path === '/callback')
        if (!callback && !authorizedDesktopCookie(req.headers.cookie)) fail(403, 'Open Trips in the desktop app.')
      }
      const write = !['GET', 'HEAD'].includes(req.method)
      if (write && (req.headers.origin !== origin || req.headers['sec-fetch-site'] === 'cross-site')) {
        fail(403, 'Open Trips in its own tab and try again.')
      }
      if (path === '/auth/status' &&
          ((req.headers.origin && req.headers.origin !== origin) || req.headers['sec-fetch-site'] === 'cross-site')) {
        fail(403, 'Open Trips in its own tab.')
      }
      const wego = path.startsWith('/wego/') || path === '/callback'
      if (!wego && !path.startsWith('/api/') && !path.startsWith('/auth/')) return serve(publicDir, path, req, res)
      if (wego && wegoRoutes) {
        if (await wegoRoutes(req, res)) return
        fail(404, 'Not found.')
      }
      if (path.startsWith('/auth/')) {
        if (!['/auth/login', '/auth/logout', '/auth/callback', '/auth/status', '/auth/desktop-result', '/auth/cancel'].includes(path)) fail(404, 'Not found.')
        if (await authRoutes(req, res)) return
        fail(404, 'Not found.')
      }
      if (path === '/api/photo') {
        if (req.method !== 'POST') fail(405, 'Method not allowed.')
        const input = await readJson(req)
        const photo = await lookupPhoto(input)
        if (!res.destroyed) send(res, 200, photo || {available:false})
        return
      }
      if (path === '/api/providers' && req.method === 'GET') return send(res, 200, {providers: providerStatus(req), wego: wegoStatus(req)})
      const isPublicFlight = path === '/api/flights/public'
      const pricesForRoute = isPublicFlight ? publicPrices : path === '/api/flights' ? flightPrices : path === '/api/quotes' ? comparePrices : null
      if (pricesForRoute) {
        if (req.method !== 'POST') fail(405, 'Method not allowed.')
        const input = await readJson(req)
        // Allow map browsing before OAuth. Reject outside origins and keep
        // the route private to this installation, including for reads.
        const controller = new AbortController()
        res.once('close', () => controller.abort())
        const prices = await pricesForRoute(input, AbortSignal.any([controller.signal, AbortSignal.timeout(isPublicFlight ? ((input.provider === 'wego' ? 68_000 : 20_000) + (input.nearOrigin || input.nearDestination ? 16_000 : 0)) : 20_000)]), req)
        if (!res.destroyed) send(res, 200, prices)
        return
      }
      const researchForRoute = path === '/api/flights/research' ? flightResearch : path === '/api/research' ? research : null
      if (!researchForRoute) fail(404, 'Not found.')
      if (req.method !== 'POST') fail(405, 'Method not allowed.')
      const body = await readJson(req)
      if (!planStatus(req)) fail(401, 'Sign in with ChatGPT and allow plan usage to research this trip.')
      // Authorization is per ChatGPT session. Let the provider enforce usage.
      const cancel = new AbortController()
      res.once('close', () => cancel.abort())
      const signal = cancel.signal
      if (res.destroyed) return
      const result = await researchForRoute(req, body, signal)
      if (!res.destroyed) send(res, 200, result)
    } catch (err) {
      if (res.destroyed || res.headersSent) return
      // Never put OAuth query values, upstream errors or local paths in logs or JSON.
      const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 503
      const message = typeof err?.publicMessage === 'string' ? err.publicMessage : 'Trips is temporarily unavailable. Try again shortly.'
      // Only forward a sanitized provider wait duration. No automatic retry.
      if (status === 429 && Number.isSafeInteger(err.retryAfter) && err.retryAfter >= 0) {
        res.setHeader('Retry-After', String(err.retryAfter))
      }
      send(res, status, { error: message })
    }
  }
}

async function main() {
  process.chdir(root) // Match the installation directory used by siwc.mjs.
  const port = Number(process.env.PORT || 5173)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid port.')
  prepareRegistrationDirectory(process.env.TRIPS_DATA_DIR || join(root, '.trips-auth'))
  if (process.argv.includes('--init')) {
    console.log('Trips registration directory ready.')
    return
  }
  const { authRoutes, planStatus } = await import('./siwc.mjs')
  const { research, researchFlightWindow } = await import('./research.mjs')
  if (![authRoutes, planStatus, research].every(fn => typeof fn === 'function')) throw Error('Missing module.')
  const { comparePrices, providerStatus, getFlightPrices, validateFlightTrip } = await import('./providers.mjs')
  const { publicFlightPrices } = await import('./public-flights.mjs')
  const { withPrices } = await import('./pricing.mjs')
  const { wegoEnv, wegoRoutes, wegoStatus } = await import('./wego.mjs')
  const priceFor = (input, signal, req) => comparePrices(input, signal, {env: wegoEnv(req)})
  const statusFor = req => providerStatus(wegoEnv(req))
  const handle = await createHandler({ authRoutes, planStatus, wegoRoutes, wegoStatus,
    comparePrices: priceFor, providerStatus: statusFor,
    publicPrices: (input, signal) => publicFlightPrices(input,signal),
    flightPrices: (input, signal, req) => getFlightPrices(input, signal, {env: wegoEnv(req)}),
    flightResearch: (req, input, signal) => {
      const rows = input?.trips ?? [input]
      if (!Array.isArray(rows) || !rows.length || rows.length > 49) fail(400, 'Choose 1–49 flight date combinations per research request.')
      return researchFlightWindow(req, rows.map(row => validateFlightTrip(row)), signal)
    },
    research: (req, body, signal) => withPrices(research, (query, abort) => priceFor(query, abort, req),
      () => statusFor(req))(req, body, signal)
  })
  const server = createServer({ requestTimeout: 10_000, headersTimeout: 10_000, connectionsCheckingInterval: 500 }, handle)
  server.on('error', err => {
    console.error(err.code === 'EADDRINUSE'
      ? 'Trips port ' + port + ' is busy. Start with a different PORT.'
      : 'Trips could not listen on the local port (' + err.code + ').')
    process.exitCode = 1
  })
  server.listen(port, host, async () => {
    const url = 'http://' + host + ':' + server.address().port + '/'
    if (process.env.TRIPS_DESKTOP === '1') {
      process.stdin.on('end', () => process.exit(0))
      process.stdin.resume()
    }
    console.log('Trips Explorer is running at ' + url)
    if (process.platform === 'darwin' && process.argv.includes('--open')) {
      const {execFile} = await import('node:child_process')
      execFile('/usr/bin/open', [url], () => {})
    }
  })
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('Unable to start Trips. Check the Node version, project files and private .trips-auth directory.')
    process.exitCode = 1
  })
}
