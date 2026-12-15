import assert from 'node:assert/strict'
import test from 'node:test'
import { comparePrices, providerStatus } from './providers.mjs'
import { providerLinks } from './provider-links.mjs'

// Every outbound request is intercepted. Never use credentials or live services.
const year = new Date().getUTCFullYear() + 1
const trip = {
  origin: 'CCU', originCity: 'Kolkata', destination: 'BKK', city: 'Bangkok', country: 'Thailand',
  start: year + '-02-01', end: year + '-02-04', adults: 2, rooms: 1, currency: 'INR', lat: 13.75, lng: 100.5
}
const key = 'fixture-secret'
const config = {
  SERPAPI_KEY: key, SKYSCANNER_API_KEY: key, SKYSCANNER_HOTEL_IDS: '{"BKK":"112233"}',
  WEGO_ACCESS_TOKEN: key, AGODA_SITE_ID: '123', AGODA_API_KEY: key,
  AGODA_API_URL: 'https://affiliateapi123.agoda.com/affiliateservice/lt_v1', AGODA_CITY_IDS: '{"BKK":456}'
}
function fixture(env, handle) {
  const calls = []
  const fetch = async (address, options) => {
    const call = { url: new URL(address), ...options, body: options.body && JSON.parse(options.body) }
    calls.push(call)
    const data = await handle(call)
    return data instanceof Response ? data : Response.json(data)
  }
  return { calls, search: (input = trip, signal) => comparePrices(input, signal, { env, fetch, pause: async () => {} }) }
}

test('missing credentials issue zero fetches and return supplier searches without guessed prices', async () => {
  const mock = fixture({}, () => assert.fail('network'))
  const result = await mock.search()
  assert.deepEqual(mock.calls, [])
  assert.deepEqual(result.quotes, [])
  assert(result.sources.length && result.sources.every(x => x.status === 'unconfigured'))
  assert.deepEqual(result.links, providerLinks(trip))
  assert.deepEqual(new Set(result.links.map(x => x.id)), new Set(['google', 'skyscanner', 'wego', 'agoda']))
  const links = Object.fromEntries(result.links.map(x => [x.name, new URL(x.url)]))
  assert.match(links['Google Flights'].searchParams.get('q'), new RegExp(trip.start + '.*' + trip.end))
  assert.match(links.Skyscanner.pathname, /ccu\/bkk\/\d{2}0201\/\d{2}0204\//)
  assert.equal(links.Skyscanner.searchParams.get('adultsv2'), '2')
  assert.equal(links.Wego.searchParams.get('toDate'), trip.end)
  assert.match(links.Wego.pathname, /from-kolkata-to-bangkok/)
  assert.equal(links.Agoda.searchParams.get('los'), '3')
  assert.equal(links['Google Hotels'].searchParams.get('checkin'), trip.start)
  for (const value of Object.values(links)) assert.equal(value.protocol, 'https:')
})

test('validation rejects calendar rollover, impossible group requests and unrecognized money before network', async () => {
  const mock = fixture(config, () => assert.fail('network'))
  for (const patch of [
    { start: year + '-02-30' }, { end: trip.start }, { end: year + '-01-29' }, { origin: 'BKK' },
    { start: '2000-01-01', end: '2000-01-04' }, { origin: 'CCU&' }, { currency: 'ZZZ' }, { adults: 0 },
    { rooms: 3 }, { rooms: 1.5 }, { adults: '2' }, { adults: 10 }, { lat: 180 }, { country: '' }
  ]) {
    await assert.rejects(mock.search({ ...trip, ...patch }), e => e.status === 400 && !!e.publicMessage)
  }
  assert.equal(mock.calls.length, 0)
})

test('SerpApi uses round trip and full stay, rejects incorrect echoed party or currency, skips multi-room stays', async () => {
  let mismatch
  const mock = fixture({ SERPAPI_KEY: key }, ({ url }) => {
    const p = { ...Object.fromEntries(url.searchParams), ...mismatch }
    if (p.engine === 'google_hotels') return {
      search_parameters: p, properties: [
        { name: 'No stay total', rate_per_night: { extracted_lowest: 5 } },
        { name: 'Hotel', total_rate: { extracted_after_taxes_fees: 350, extracted_lowest: 300 } }
      ]
    }
    return { search_parameters: p, best_flights: [
      { departure_token: 'token', flights: [{ airline: 'Example' }], price: 2000, type: 'Round trip' },
      { departure_token: 'token', flights: [{}], price: 4, type: 'One way' },
      { flights: [{}], price: 5 }
    ] }
  })
  const result = await mock.search()
  assert.deepEqual(result.quotes.map(q => q.total), [2000, 350])
  assert.equal(mock.calls.length, 2)
  for (const { url, redirect } of mock.calls) {
    assert.equal(url.searchParams.get('api_key'), key)
    assert.equal(url.searchParams.get('adults'), '2')
    assert.equal(url.searchParams.get('currency'), 'INR')
    assert.equal(redirect, 'error')
  }
  assert(!JSON.stringify(result).includes(key))
  for (const override of [{ currency: 'USD' }, { adults: 1 }, { return_date: trip.start, check_in_date: trip.end }]) {
    mismatch = override
    assert.deepEqual((await mock.search()).quotes, [])
  }
  mismatch = null
  const n = mock.calls.length
  const multi = await mock.search({ ...trip, rooms: 2 })
  assert.equal(mock.calls.length - n, 1)
  assert.equal(multi.quotes[0].kind, 'flight')
})

test('Skyscanner reads a single booking across both legs, scales currencies once and requests correct stay dates', async () => {
  const price = (unit, amount, items = [{}]) => ({ price: { amount, unit }, items, agentIds: ['agent'] })
  const mock = fixture({ SKYSCANNER_API_KEY: key, SKYSCANNER_HOTEL_IDS: config.SKYSCANNER_HOTEL_IDS }, ({ url }) => {
    if (url.pathname.endsWith('/create')) return { sessionToken: 'abc/123', status: 'RESULT_STATUS_INCOMPLETE' }
    const results = url.pathname.includes('/flights/') ? {
      agents: { agent: { name: 'Agent' } },
      itineraries: {
        a: { legIds: ['out', 'back'], pricingOptions: [
          price('PRICE_UNIT_MILLI', '1234560'), price('PRICE_UNIT_UNSPECIFIED', '123'),
          price('PRICE_UNIT_WHOLE', 2, [{}, {}]), price('PRICE_UNIT_CENTI', 'bad')
        ] },
        b: { legIds: ['out'], pricingOptions: [price('PRICE_UNIT_WHOLE', '4')] }
      }
    } : {
      hotelsPricingOptions: {
        a: { price: { price: 699, currency: 'INR' }, hotelId: '1', deeplink: 'https://agw.skyscnr.com/a' },
        b: { price: { price: 100, currency: 'USD' }, hotelId: '2', roomName: 'Other', deeplink: 'https://agw.skyscnr.com/b' }
      },
      hotelContent: { 1: { hotelName: 'Inn' } }
    }
    return { status: 'RESULT_STATUS_COMPLETE', content: { results } }
  })
  const result = await mock.search()
  assert.deepEqual(result.quotes.map(q => q.total), [1234.56, 699])
  assert(result.quotes[1].subtotal && result.quotes[1].note.includes('exclude'))
  assert.equal(mock.calls.length, 4)
  const [flight, hotel] = mock.calls
  assert.equal(flight.headers['x-api-key'], key)
  assert.equal(flight.body.query.queryLegs[1].originPlaceId.iata, 'BKK')
  assert.deepEqual(flight.body.query.queryLegs[1].date, { year, month: 2, day: 4 })
  assert.equal(hotel.body.query.entityId, '112233')
  assert.equal(hotel.body.query.rooms, 1)
  assert.equal(hotel.body.query.adults, 2)
  assert.equal(hotel.body.query.checkoutDate.day, 4)
  assert(mock.calls.slice(2).every(x => x.url.pathname.endsWith('abc%2F123')))
})

test('Wego adds only explicitly extra daily taxes to the whole stay once and validates occupancy', async () => {
  const occupancy = { adults: 2, rooms: 1, children: 0 }
  const stay = { checkIn: trip.start, checkOut: trip.end, nights: 3, occupancy }
  const mock = fixture({ WEGO_ACCESS_TOKEN: key }, ({ url, method }) => {
    if (method === 'POST') return { searchId: 'AA', occupancy }
    if (url.pathname.endsWith('/search-link')) return { searchUrl: 'https://www.wego.com/flights?result=AA' }
    const data = { searchId: 'AA', currencyCode: 'INR', metadata: { snapshotFareCount: 1 } }
    if (url.pathname.includes('/hotels/')) return {
      ...data, stay, searchComplete: true,
      results: [{ price: { total: 3000, localTaxPerNight: 5, taxAmountPerNight: 10 }, name: 'Hotel',
        pageUrl: 'https://www.wego.com/hotels/123' }]
    }
    return { ...data, results: [{ legs: [{}, {}], stops: 1, price: { total: 2250 } }] }
  })
  const result = await mock.search()
  assert.deepEqual(result.quotes.map(q => q.total), [2250, 3045])
  assert.equal(new URL(result.quotes[0].url).searchParams.get('result'), 'AA')
  assert.equal(mock.calls[0].body.toDate, trip.end)
  assert.equal(mock.calls[1].body.lat, trip.lat)
  assert(mock.calls.every(x => x.headers.authorization === 'Bearer ' + key))
  stay.nights = 4
  assert.deepEqual((await mock.search()).quotes.map(x => x.kind), ['flight'])
  stay.nights = 3
  stay.occupancy = { ...occupancy, adults: 1 }
  assert.deepEqual((await mock.search()).quotes.map(x => x.kind), ['flight'])
})

test('Agoda authenticates only to its HTTPS API and validates dates, occupancy, currency and landing URL', async () => {
  const query = new URLSearchParams({ hid: '42', currency: 'INR', checkin: trip.start, checkout: trip.end,
    NumberofAdults: '2', NumberofChildren: '0', Rooms: '1' })
  const good = { hotelId: 42, hotelName: 'Inn', dailyRate: 125.75, currency: 'INR',
    landingURL: 'https://www.agoda.com/partners/partnersearch.aspx?' + query }
  const rows = [good, { ...good, hotelName: 'Invalid', landingURL: good.landingURL.replace('2&NumberofChildren', '1&NumberofChildren') },
    { ...good, hotelName: 'Foreign', landingURL: good.landingURL.replace('agoda.com', 'agoda.com.invalid') },
    { ...good, hotelName: 'Currency mismatch', currency: 'USD' }]
  const env = Object.fromEntries(Object.entries(config).filter(([k]) => k.startsWith('AGODA')))
  const mock = fixture(env, () => ({ results: rows }))
  const result = await mock.search()
  assert.deepEqual(result.quotes.map(q => q.total), [377.25])
  assert(result.quotes[0].subtotal)
  assert.equal(mock.calls[0].body.criteria.cityId, 456)
  assert.equal(mock.calls[0].headers.authorization, '123:' + key)
  await mock.search({ ...trip, rooms: 2 })
  await mock.search({ ...trip, destination: 'TYO' })
  assert.equal(mock.calls.length, 1)
  for (const url of ['http://affiliateapi123.agoda.com/affiliateservice/lt_v1', 'https://agoda.com.invalid/',
    'https://affiliateapi123.agoda.com/affiliateservice/lt_v1#fragment']) {
    assert(providerStatus({ ...env, AGODA_API_URL: url }).every(s => !s.configured))
  }
})

test('supplier failures are isolated, polling bounded, redirects blocked and errors sanitized', async () => {
  const mock = fixture(config, ({ url, method }) => {
    if (url.hostname === 'serpapi.com') throw Error(url.href)
    if (url.hostname === 'api.wego.com') return method === 'POST'
      ? { searchId: 'aa', occupancy: { adults: 2, rooms: 1 } } : { searchId: 'aa', results: [] }
    if (url.hostname.includes('skyscanner')) return { sessionToken: 'pending', status: 'RESULT_STATUS_INCOMPLETE' }
    return new Response(key, { status: 429 })
  })
  const result = await mock.search()
  assert.equal(mock.calls.length, 17)
  assert(mock.calls.every(x => x.redirect === 'error'))
  assert(result.sources.find(x => x.id === 'agoda').note.includes('limit'))
  assert.deepEqual(result.quotes, [])
  assert(!JSON.stringify([result, providerStatus(config)]).includes(key))
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(mock.search(trip, abort.signal), { name: 'AbortError' })
  assert.equal(mock.calls.length, 17)
})

test('a supplier 429 pauses later destination requests without retrying or exposing errors', async () => {
  const mock = fixture({ SERPAPI_KEY: key }, () =>
    new Response(key, { status: 429, headers: { 'Retry-After': '90' } }))
  await mock.search()
  const first = mock.calls.length
  assert(first > 0)
  const blocked = await mock.search({ ...trip, destination: 'HKT', city: 'Phuket' })
  assert.equal(mock.calls.length, first)
  assert(blocked.sources.filter(s => s.id === 'google').every(s => s.status === 'error' && s.note.includes('limit')))
})

test('UAE booking market is explicit and separate from the passport and home country', async () => {
  const mock=fixture(config,()=>({}))
  await mock.search({...trip,market:'AE',passport:'not-to-be-shared',residence:'not-to-be-shared'})
  assert(mock.calls.some(v=>v.url.searchParams.get('gl')==='ae'))
  assert(mock.calls.some(v=>v.body?.query?.market==='AE'))
  assert.equal(mock.calls.filter(v=>v.body?.siteCode==='AE').length,2)
  assert(!JSON.stringify(mock.calls).includes('not-to-be-shared'))
  await assert.rejects(mock.search({...trip,market:'OTHER'}),e=>e.status===400)
})
