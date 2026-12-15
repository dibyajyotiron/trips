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
    assert.equal(wego.origin + wego.pathname, 'https://www.wego.com/flights')
    assert.deepEqual(Object.fromEntries(wego.searchParams), {
      from: origin, to: 'TFS', fromDate: search.start, toDate: search.end, cabin: 'economy', adults: '2', currency: 'AED'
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
  assert.equal(wego.href, 'https://www.wego.com/flights')
})

test('bad dates, routes or counts never create misleading links', () => {
  for (const invalid of [{ start: '2030-02-31' }, { adults: 0 }, { returnAirport: 'DXB' },
    { destination: 'FRA/..' }, { returnAirport: 'FRA/..' }, { currency: 'AED#' }]) {
    assert.deepEqual(providerLinks({ ...search, ...invalid }), [])
  }
})
