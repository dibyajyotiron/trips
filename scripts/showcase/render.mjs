// Run `node scripts/showcase/render.mjs` in a checkout after building public/explore.
// Open the printed loopback URL. Capture the opening screen, then choose
// Find destinations → Bangkok → Itinerary. Ctrl+C closes this test server.
// Only the three stock photos use the network. Set SHOWCASE_CACHE to a directory
// containing BKK.jpg, ATH.jpg and SEZ.jpg for an entirely offline preview.
// This is the real interface with fictional responses. No auth, storage or AI calls.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const bundle = 'public/explore'
const year = Math.max(2027, new Date().getUTCFullYear() + 1)
const pictures = JSON.parse(readFileSync('explorer/ui/images.json', 'utf8'))
const profile = {
  origin: 'DXB', originName: 'Dubai', passport: 'Canada', residence: 'United Arab Emirates',
  currency: 'USD', market: 'AE', adults: 2, budget: '3600',
  interests: ['Food', 'Culture', 'Beaches'], start: year + '-02-12', end: year + '-02-19', flex: 3,
  notes: 'Street markets, old neighbourhoods and a day by the water. We love exploring on foot.'
}
const account = '00000000-0000-4000-8000-000000000001'
const vault = { ['trips.v3.prefs.' + account]: JSON.stringify(profile) }
const itinerary = [
  ['A sunset on the river', 'Settle into the old town. Take the ferry across the Chao Phraya for dinner overlooking Wat Arun.', 'Tha Tien', 'Wat Arun'],
  ['Temples and flower markets', 'Visit Wat Pho before the day heats up. Walk to the flower market for garlands and fresh mango.', 'Wat Pho', 'Pak Khlong Talat'],
  ['Along the canals', 'Cross to Thonburi and take a long-tail boat through the neighbourhood canals.', 'Thonburi'],
  ['An evening in Chinatown', 'Follow the murals through Talat Noi, then sample noodles and toasted buns along Yaowarat Road.', 'Talat Noi', 'Yaowarat Road'],
  ['Island escape', 'Start early for a day trip to Ko Lan via Pattaya. Leave time to catch the return ferry.', 'Ko Lan'],
  ['Art and silks', 'Explore the teak houses and silk collection, then head to the galleries near Siam.', 'Jim Thompson House'],
  ['The green bend', 'Take a ferry to Bang Krachao and hire bikes for a ride under the palms.', 'Bang Krachao'],
  ['A slow morning', 'Finish with a walk in the park and a final iced coffee before the airport transfer.', 'Lumphini Park']
].map(([title, activity, ...places], i) => {
  const date = year + '-02-' + (12 + i)
  return { title, date, end: date, activities: [activity], places, sources: [] }
})
const cities = [
  ['BKK', 'Bangkok', 'Thailand', 13.756, 100.502, 4900, 'Ride the river to Wat Arun at sunset, then follow the street food stalls through Chinatown.', [1150, 770, 54, 84, 0, 480]],
  ['ATH', 'Athens', 'Greece', 37.98, 23.73, 3275, 'Trace the lanes of Plaka, explore the Acropolis and spend an afternoon on the Riviera.', [1080, 980, 94, 110, 0, 600]],
  ['SEZ', 'Mahé', 'Seychelles', -4.67, 55.47, 3325, 'Pair a morning in Victoria’s market with a swim in the clear waters of Beau Vallon.', [1440, 1190, 78, 98, 0, 530]]
]
const destinations = cities.map(([id, name, country, lat, lng, distanceKm, why, amounts]) => ({
  id, name, country, lat, lng, distanceKm, why,
  start: profile.start, end: profile.end, sources: [], sights: [], quotes: [],
  ...(id === 'BKK' && { days: itinerary, planKind: 'itinerary' }),
  costs: Object.fromEntries(['flight', 'hotel', 'transfer', 'transit', 'visa', 'food'].map((kind, i) =>
    [kind, { total: amounts[i], estimated: true }]))
}))
const photos = {}
for (const { id, country, name } of destinations) {
  const url = new URL(pictures[id].url)
  if (url.origin !== 'https://images.unsplash.com') throw Error('Unexpected image source')
  const bytes = process.env.SHOWCASE_CACHE
    ? readFileSync(join(process.env.SHOWCASE_CACHE, id + '.jpg'))
    : execFileSync('curl', ['-q', '-fsS', '--max-time', '20', url.href], {maxBuffer: 4_000_000})
  photos[country] = { src: 'data:image/jpeg;base64,' + bytes.toString('base64'),
    title: name, href: pictures[id].src, credit: 'Unsplash' }
}

// Supply the same in-memory mock interface used by the frontend tests.
const seed = `window.webkit = {messageHandlers:{tripsVault:{
  postMessage:async message => message.action === 'load' ? ${JSON.stringify(vault)} : true
}}}`
const types = {
  'index.html': 'text/html; charset=utf-8', 'trips.css': 'text/css',
  'trips.js': 'text/javascript', 'app.webmanifest': 'application/manifest+json',
  'earth.jpg': 'image/jpeg', 'day.jpg': 'image/jpeg', 'clouds.jpg': 'image/jpeg'
}
const assets = new Map()
for (const [file, type] of Object.entries(types)) {
  const content = readFileSync(join(bundle, file))
  if (file === 'index.html') {
    const html = content.toString().replace('<head>', '<head><script src="/seed.js"></script>')
      .replace('<title>', '<title>Fictional preview · ')
    assets.set('/', { type, content: html })
  } else assets.set('/explore/' + file, { type, content })
}
assets.set('/seed.js', { type: 'text/javascript', content: seed })

const server = createServer(async (req, res) => {
  const base = '127.0.0.1:' + server.address().port
  if (req.headers.host !== base || (req.headers.origin && req.headers.origin !== 'http://' + base)) {
    return res.writeHead(403).end()
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'none'; frame-ancestors 'none'; form-action 'none'")
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const send = data => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)) }
  const path = req.url
  if (path === '/auth/status') return send({signedIn: true, planEnabled: true, activeId: account, desktop: true, accounts: []})
  if (path === '/api/providers') return send({providers: [], wego: {connected: false}})
  if (path === '/api/research') return send({destinations})
  if (path === '/api/photo') {
    try {
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 4096) return res.writeHead(413).end()
      }
      const { country } = JSON.parse(body)
      return send(Object.hasOwn(photos, country) ? photos[country] : {})
    } catch { return res.writeHead(400).end() }
  }
  const asset = assets.get(path)
  if (!asset) return res.writeHead(404).end()
  res.setHeader('Content-Type', asset.type)
  res.end(asset.content)
})
server.listen(0, '127.0.0.1', () => {
  console.log('Fictional screenshot fixture • http://127.0.0.1:' + server.address().port)
})
