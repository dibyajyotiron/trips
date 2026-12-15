import assert from 'node:assert/strict'
import test from 'node:test'
import { providerLinks } from './provider-links.mjs'

const search = { origin: 'DXB', destination: 'TFS', city: 'Tenerife', country: 'Spain', start: '2030-04-02',
  end: '2030-04-09', adults: 2, currency: 'AED', passport: 'private', notes: 'private' }

test('airport-specific Tenerife links retain dates and adult count without Wego city slugs', () => {
  for (const origin of ['CCU', 'DXB']) {
    const flights = providerLinks({ ...search, origin }).filter(l => l.kind === 'flight')
    const [google, sky, wego] = flights.map(l => new URL(l.url))
    assert.equal(google.host, 'www.google.com')
    assert.match(google.searchParams.get('q'), new RegExp(origin + ' to TFS.*2030-04-02.*2030-04-09.*2 adults'))
    assert.equal(sky.pathname, '/transport/flights/' + origin.toLowerCase() + '/tfs/300402/300409/')
    assert.equal(sky.searchParams.get('adultsv2'), '2')
    const region = origin === 'CCU' ? 'IN' : 'AE'
    const suffix = region === 'IN' ? 'co.in' : 'ae'
    assert.equal(google.searchParams.get('gl'), region)
    assert.equal(google.searchParams.get('curr'), search.currency)
    assert.equal(sky.hostname, 'www.skyscanner.' + suffix)
    assert.equal(sky.searchParams.get('market'), region)
    assert.equal(sky.searchParams.get('currency'), search.currency)
    assert.equal(sky.searchParams.get('sortby'), 'cheapest')
    assert.equal(wego.origin + wego.pathname, 'https://www.wego.' + suffix + '/flights')
    assert.deepEqual(Object.fromEntries(wego.searchParams), {
      siteCode: region, locale: 'en', from: origin, to: 'TFS', fromDate: search.start, toDate: search.end, cabin: 'economy', adults: '2', currency: 'AED'
    })
    assert.doesNotMatch(JSON.stringify(flights), /private|cheapest-flights/)
  }
})

test('different return airports produce a multi-city query and distinct one-way links', () => {
  const links = providerLinks({ ...search, returnAirport: 'TFN', multiStop: true })
  assert.ok(links.every(l => l.kind === 'flight'))
  const [google, out, inbound, wego] = links.map(l => new URL(l.url))
  assert.match(google.searchParams.get('q'), /DXB to TFS on 2030-04-02.*TFN to DXB on 2030-04-09/)
  assert.equal(out.pathname, '/transport/flights/dxb/tfs/300402/')
  assert.equal(inbound.pathname, '/transport/flights/tfn/dxb/300409/')
  assert.equal(out.searchParams.get('rtn'), '0')
  assert.equal(inbound.searchParams.get('rtn'), '0')
  assert.equal(wego.origin + wego.pathname, 'https://www.wego.ae/flights')
  assert.equal(wego.searchParams.has('fromDate'), false)
  assert.equal(wego.searchParams.has('toDate'), false)
})

test('bad dates, routes or counts never create misleading links', () => {
  for (const invalid of [{ start: '2030-02-31' }, { adults: 0 }, { returnAirport: 'DXB' },
    { destination: 'FRA/..' }, { returnAirport: 'FRA/..' }, { currency: 'AED#' }]) {
    assert.deepEqual(providerLinks({ ...search, ...invalid }), [])
  }
})

test('a manual market changes all three sites without changing the airports or currency', () => {
  for (const [market, skySuffix, wegoDomain] of [
    ['GB', 'net', 'wegotravel.co.uk'], ['US', 'com', 'wego.com'], ['IN', 'co.in', 'wego.co.in']
  ]) {
    const [google, sky, wego] = providerLinks({ ...search, market }).map(l => new URL(l.url))
    assert.equal(google.searchParams.get('gl'), market)
    assert.match(google.searchParams.get('q'), /DXB to TFS/)
    assert.equal(sky.hostname, 'www.skyscanner.' + skySuffix)
    assert.equal(sky.searchParams.get('market'), market === 'GB' ? 'UK' : market)
    assert.equal(wego.hostname, 'www.' + wegoDomain)
    assert.equal(wego.searchParams.get('siteCode'), market)
    assert.equal(wego.searchParams.get('currency'), 'AED')
  }
})

test('one-way flight-only searches omit stale return and hotel parameters', () => {
  for (const end of [undefined, search.end]) {
    const links = providerLinks({ ...search, tripType:'oneway', end, returnAirport:'TFN' })
    assert.equal(links.length, 3)
    assert.ok(links.every(l => l.kind === 'flight'))
    const [google, sky, wego] = links.map(l => new URL(l.url))
    assert.match(google.searchParams.get('q'), /One-way flights from DXB to TFS on 2030-04-02/)
    assert.equal(sky.pathname, '/transport/flights/dxb/tfs/300402/')
    assert.equal(sky.searchParams.get('rtn'), '0')
    assert.equal(wego.searchParams.get('fromDate'), search.start)
    assert.equal(wego.searchParams.has('toDate'), false)
    assert.doesNotMatch(JSON.stringify(links), /TFN|2030-04-09|300409/)
  }
})

test('two arbitrary legs keep the initial market, support same-day travel and do not create false Wego returns', () => {
  const trip = { tripType:'multi', origin:'CCU', destination:'DXB', start:search.start, end:search.start,
    secondOrigin:'AUH', secondDestination:'CDG' }
  const links = providerLinks(trip)
  assert.equal(links.length, 4)
  const [google, sky1, sky2, wego] = links.map(l => new URL(l.url))
  assert.match(google.searchParams.get('q'), /CCU to DXB on 2030-04-02 and from AUH to CDG on 2030-04-02/)
  assert.equal(sky1.pathname, '/transport/flights/ccu/dxb/300402/')
  assert.equal(sky2.pathname, '/transport/flights/auh/cdg/300402/')
  assert.equal(sky2.hostname, 'www.skyscanner.co.in')
  assert.equal(wego.hostname, 'www.wego.co.in')
  assert.equal(wego.searchParams.has('from'), false)
  for (const invalid of [{ secondOrigin:undefined }, { secondDestination:'AUH' }, { end:'2029-01-01' },
    { tripType:'unknown' }, { secondDestination:'X??' }]) {
    assert.deepEqual(providerLinks({ ...trip, ...invalid }), [])
  }
})
