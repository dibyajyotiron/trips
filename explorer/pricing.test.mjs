import assert from 'node:assert/strict'
import test from 'node:test'
import { withPrices } from './pricing.mjs'

const year = new Date().getUTCFullYear() + 1
const request = {
  origin: 'CCU', originName: 'Kolkata', start: year + '-03-10', end: year + '-03-14', flex: 2,
  adults: 3, currency: 'INR', passport: 'private', notes: 'private', interests: ['private']
}
const destination = {
  id: 'BKK', name: 'Bangkok', country: 'Thailand', lat: 13.75, lng: 100.51,
  start: year + '-03-12', end: year + '-03-16', why: 'Explanation', quotes: [],
  costs: { hotel: { estimated: true, total: 6000 } }, sources: [{ url: 'https://example.org' }]
}
const status = [{ id: 'wego', name: 'Wego', kind: 'hotel', status: 'ok' }]
const connected = () => [{ id: 'wego', name: 'Wego', configured: true }]
const quote = trip => ({
  kind: 'hotel', provider: 'Wego', sourceType: 'supplier', title: 'Hotel', total: 6500, adults: trip.adults,
  rooms: trip.rooms, nights: trip.nights, currency: trip.currency, start: trip.start, end: trip.end,
  origin: trip.origin, destination: trip.destination, url: 'https://www.wego.com/hotels/123'
})

test('supplier requests follow the departure market or an explicit choice and reject cross-market quotes',async()=>{
  const calls=[]
  const run=withPrices(async()=>({quotes:[]}),async trip=>{
    calls.push(trip.market)
    return {quotes:[{...quote(trip),market:trip.market},{...quote(trip),market:'IN',total:3000}],sources:status}
  },connected)
  const fromDubai={...request,mode:'prices',destination,origin:'DXB',originName:'Dubai'}
  const automatic=await run({},fromDubai)
  const manual=await run({}, {...fromDubai,market:'JP'})
  assert.deepEqual(calls,['AE','JP'])
  assert.deepEqual(automatic.quotes.map(q=>q.market),['AE'])
  assert.deepEqual(manual.quotes.map(q=>q.market),['JP'])
})

test('only validated destinations are priced, two at once and eight at most, preserving rank and evidence', async () => {
  const discovered = ['BKK', 'DPS', 'DEL', 'HKT', 'DXB', 'LHR', 'HAN', 'SGN', 'CDG'].map(id => ({ ...destination, id }))
  const input = { mode: 'discover', destinations: discovered, sources: destination.sources }
  const calls = []
  let concurrent = 0, peak = 0, researchCalls = 0
  const run = withPrices(async () => { researchCalls++; return input }, async trip => {
    calls.push(trip)
    concurrent++
    peak = Math.max(peak, concurrent)
    await new Promise(resolve => setImmediate(resolve))
    concurrent--
    return { quotes: [quote(trip)], sources: status }
  }, connected)
  const result = await run({}, request)
  assert.equal(researchCalls, 1)
  assert.equal(calls.length, 8)
  assert.equal(peak, 2)
  assert.equal(calls[0].rooms, 2)
  assert.equal(calls[0].nights, 4)
  assert.equal(calls[0].start, destination.start)
  assert.equal(calls[0].end, destination.end)
  assert(!JSON.stringify(calls).includes('private'))
  assert.deepEqual(result.destinations.map(x => x.id), discovered.map(x => x.id))
  assert.equal(result.destinations[8], discovered[8])
  for (const d of result.destinations.slice(0, 8)) {
    assert.equal(d.quotes[0].destination, d.id)
    assert.equal(d.costs.hotel.estimated, true)
    assert.deepEqual(d.sourcesStatus, status)
    assert.deepEqual(d.sources, destination.sources)
    assert.equal(d.links.length, 5)
  }
  assert.deepEqual(result.sources, input.sources)
  assert.deepEqual(input.destinations[0].quotes, [])
})

test('country and itinerary skip supplier calls when appropriate, validation errors never trigger prices', async () => {
  let calls = 0
  const noCall = async () => { calls++ }
  const input = { destinations: [destination], sources: destination.sources }
  const run = withPrices(async () => input, noCall, () => [{ id: 'wego', configured: false }])
  const country = await run({}, { ...request, mode: 'country', country: 'Thailand' })
  assert.equal(country.destinations[0].sourcesStatus[0].status, 'unconfigured')
  assert.equal(country.destinations[0].links.length, 5)
  assert.equal(await run({}, { ...request, mode: 'itinerary' }), input)
  await assert.rejects(withPrices(async () => { throw Error('Research failed') }, noCall, connected)({}, request))
  assert.equal(calls, 0)
})

test('out-of-window dates, malformed locations and duplicate gateway IDs do not trigger extra requests', async () => {
  let calls = 0
  const input = { destinations: [
    { ...destination, id: 'HKT', start: year + '-03-13', end: year + '-03-17' },
    { ...destination, id: 'DEL', end: year + '-03-18' },
    { ...destination, id: 'DXB', name: 'https://test.invalid/' }, destination, destination
  ] }
  const run = withPrices(async () => input, async () => { calls++; throw Error('secret') }, connected)
  const result = await run({}, { ...request, mode: 'country' })
  assert.equal(calls, 1)
  assert.deepEqual(result.destinations.map(x => x.sourcesStatus[0].status),
    ['unavailable', 'unavailable', 'unavailable', 'error', 'unavailable'])
  assert(!JSON.stringify(result).includes('secret'))
  assert.equal(result.destinations[3].links.length, 5)
  await run({}, { ...request, adults: 25 })
  assert.equal(calls, 1)
})

test('selected prices keep web sources and merge only matching supplier offers once, with subtotals last', async () => {
  const web = {
    kind: 'flight', provider: 'Web', title: 'Round trip', total: 9000, currency: request.currency,
    adults: 3, start: destination.start, end: destination.end, sourceType: 'web', url: 'https://example.org'
  }
  const run = withPrices(async () => ({ quotes: [web], sources: destination.sources }), async trip => {
    const good = quote(trip)
    return { quotes: [
      good, good, { ...good, subtotal: true, total: 5000 }, { ...good, kind: 'food' }, { ...good, rooms: 1 },
      { ...good, adults: 1 }, { ...good, nights: 2 }, { ...good, destination: 'HKT' },
      { ...good, start: request.start }, { ...good, currency: 'USD' }
    ], sources: status }
  }, connected)
  const result = await run({}, { ...request, mode: 'prices', destination })
  assert.deepEqual(result.quotes.map(q => q.total), [9000, 6500, 5000])
  assert.equal(result.sources, destination.sources)
  assert.deepEqual(result.sourcesStatus, status)
  assert.equal(result.links.length, 5)
})

test('cancelling research stops subsequent searches and preserves the abort reason', async () => {
  let calls = 0
  const controller = new AbortController()
  const run = withPrices(async () => ({ destinations: [destination] }), async () => {
    calls++
    controller.abort()
    throw Error('superseded')
  }, connected)
  await assert.rejects(run({}, request, controller.signal), { name: 'AbortError' })
  assert.equal(calls, 1)
})

test('a destination guide with an independent price request never doubles supplier calls',async ()=>{
 let calls=0
 const response={sources:[],weather:'Sunny',quotes:[]}
 const run=withPrices(async()=>response,async()=>{calls++;return {quotes:[],sources:[]}},()=>[{id:'google',configured:true}])
 const res=await run({}, {...request,mode:'prices',destination,partnerCheck:'separate'})
 assert.equal(calls,0)
 assert.deepEqual(res,response)
})

test('separate fares for the same seller and price retain distinct flight times', async () => {
  const run = withPrices(async () => ({ quotes: [] }), async trip => {
    const flight = { ...quote(trip), kind: 'flight', title: 'Round trip', seller: 'Agent',
      legs: [{ from: 'CCU', to: 'BKK', departure: trip.start + 'T08:15' }] }
    return { quotes: [flight, flight, { ...flight, legs: [{ ...flight.legs[0], departure: trip.start + 'T15:30' }] },
      { ...flight, seller: 'Other agent' }], sources: [] }
  }, connected)
  const result = await run({}, { ...request, mode: 'prices', destination })
  assert.equal(result.quotes.length, 3)
})

test('multi-city journeys exclude incompatible fares and single-hotel searches', async () => {
  let calls = 0
  const route = { returnAirport: 'HKT', bases: [{ name: 'Bangkok' }, { name: 'Phuket' }] }
  const run = withPrices(async () => ({ route, quotes: [{ kind: 'hotel' }, { kind: 'flight' }] }), async () => {
    calls++
    return { quotes: [], sources: [] }
  }, connected)
  const result = await run({}, { ...request, mode: 'prices', destination })
  assert.equal(calls, 0)
  assert.deepEqual(result.quotes, [])
  assert.ok(result.links.every(l => l.kind === 'flight'))
  assert.match(Buffer.from(new URL(result.links[0].url).searchParams.get('tfs'),'base64url').toString('latin1'), /HKT.*CCU/)
})

test('multi-stop itineraries returning via the same airport keep only applicable flights', async () => {
  const route = { returnAirport: 'BKK', bases: [{ name: 'Bangkok' }, { name: 'Phuket' }] }
  const run = withPrices(async () => ({ route, quotes: [] }), async trip => {
    assert.equal(trip.multiStop, true)
    assert.equal(trip.returnAirport, 'BKK')
    assert.equal(trip.bases, undefined)
    return { quotes: [quote(trip), { ...quote(trip), kind: 'flight', title: 'Round trip' }], sources: [] }
  }, connected)
  const result = await run({}, { ...request, mode: 'prices', destination })
  assert.deepEqual(result.quotes.map(q => q.kind), ['flight'])
})
