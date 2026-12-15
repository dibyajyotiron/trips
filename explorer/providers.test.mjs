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

function googleOutbound(time = '09:00') {
  return {airline:'Example', flight_number:'EX 32',
    departure_airport:{id:trip.origin, time:trip.start+' '+time},
    arrival_airport:{id:trip.destination, time:trip.start+' 14:00'}}
}
function skyRoute() {
  const leg = (from,to,day) => ({originPlaceId:from, destinationPlaceId:to, stopCount:0,
    departureDateTime:{year, month:2, day, hour:9, minute:45},
    arrivalDateTime:{year, month:2, day, hour:13, minute:40}, marketingCarrierIds:['EX']})
  return {
    places:{a:{iata:trip.origin}, b:{iata:trip.destination}},
    carriers:{EX:{iata:'EX', name:'Example Air'}},
    segments:{s:{marketingCarrierId:'EX',marketingFlightNumber:'52'}},
    legs:{out:{...leg('a','b',1),segmentIds:['s']},back:leg('b','a',4)}
  }
}
function wegoRoute() {
  const leg = (from,to,date) => ({from, to, departsAt:date+'T02:10:00+05:30',
    arrivesAt:date+'T07:00:00+07:00', stops:0, durationMinutes:200, airlines:['EX'],
    airlinesDetail:[{code:'EX',name:'Example Air'}], segments:[{flightNumber:'EX 23'}]})
  return [leg(trip.origin,trip.destination,trip.start),leg(trip.destination,trip.origin,trip.end)]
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
  assert.equal(links.Wego.pathname, '/flights')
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
      { departure_token: 'token', flights: [googleOutbound()], price: 2000, type: 'Round trip' },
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
      ...skyRoute(), agents: { agent: { name: 'Agent' } },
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
    const data = { searchId: 'AA', currencyCode: 'INR', metadata: { snapshotFareCount: 1, snapshotTripCount: 1 } }
    if (url.pathname.includes('/hotels/')) return {
      ...data, stay, searchComplete: true,
      results: [{ price: { total: 3000, localTaxPerNight: 5, taxAmountPerNight: 10 }, name: 'Hotel',
        pageUrl: 'https://www.wego.com/hotels/123' }]
    }
    return { ...data, results: [{ legs: wegoRoute(), stops: 0, price: { total: 2250 } }] }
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

test('Google keeps multiple outbound options, never invents a return or exposes a search token', async () => {
  const row = time => ({departure_token:'private-token', type:'Round trip', price:2400,
    flights:[googleOutbound(time)]})
  const mock = fixture({SERPAPI_KEY:key}, ({url}) => ({
    search_parameters:Object.fromEntries(url.searchParams),
    best_flights:[row('08:00'),row('09:00'),row('08:00'),
      {...row('10:00'), price:4, currency:'USD'},
      {...row('11:00'), price:5, price_per_person:5},
      {...row('12:00'), flights:[{...googleOutbound(), departure_airport:{id:'DEL',time:trip.start+' 12:00'}}]}],
    search_metadata:{google_flights_url:'https://www.google.com/travel/flights?hl=en'}
  }))
  const {quotes} = await mock.search()
  assert.equal(quotes.length,2)
  assert.equal(quotes[0].legs[0].departure,trip.start+'T08:00')
  assert.equal(quotes[1].legs[0].departure,trip.start+'T09:00')
  assert.deepEqual(quotes[0].airlines,['Example'])
  assert.deepEqual(quotes[0].legs[0].flightNumbers,['EX 32'])
  assert(quotes.every(q=>q.partial && q.total===2400 && q.legs.length===1 && q.linkType==='search'))
  assert(!JSON.stringify(quotes).includes('private-token'))
})

test('Skyscanner retains unchanged results, checks both airports and dates, and links only to allowed sellers', async () => {
  const options = (seller,amount,deepLink) => ({price:{amount, unit:'PRICE_UNIT_CENTI', currency:'INR'},
    items:[{agentId:seller,deepLink}]})
  const pricingOptions = [options('one','123456','https://agw.skyscnr.com/book/1'),
    options('two','126000','https://agw.skyscnr.com.invalid/another'),
    {...options('two','88',''),price:{amount:'88',unit:'PRICE_UNIT_CENTI',currency:'USD'}}]
  const route = skyRoute()
  const mock = fixture({SKYSCANNER_API_KEY:key}, ({url}) => url.pathname.endsWith('create') ?
    {sessionToken:'fixture',status:'RESULT_STATUS_INCOMPLETE',content:{results:{
      ...route, agents:{one:{name:'Seller A'},two:{name:'Seller B'}},
      itineraries:{a:{legIds:['out','back'],pricingOptions}}}}} :
    {action:'RESULT_ACTION_NOT_MODIFIED',status:'RESULT_STATUS_COMPLETE',content:{results:{}}})
  const {quotes} = await mock.search()
  assert.deepEqual(quotes.map(q=>q.total),[1234.56,1260])
  assert.deepEqual(quotes.map(q=>q.seller),['Seller A','Seller B'])
  assert.deepEqual(quotes.map(q=>q.linkType),['booking','search'])
  assert(!JSON.stringify(quotes).includes('.invalid'))
  assert.deepEqual(quotes[0].airlines,['Example Air'])
  assert.deepEqual(quotes[0].legs[0].flightNumbers,['EX 52'])
  assert.equal(quotes[0].legs[1].departure,trip.end+'T09:45')
  assert.equal(quotes[0].partial,false)
  route.legs.back.departureDateTime.day=3
  assert.deepEqual((await mock.search()).quotes,[])
  route.legs.back.departureDateTime.day=4
  route.places.b.iata='HKT'
  assert.deepEqual((await mock.search()).quotes,[])
})

test('Wego binds details to a trip and seller, validates all dates in local time and rejects per-person or foreign fares', async () => {
  const [outbound,back] = wegoRoute()
  const tripId='search:trip-1'
  let detail = {tripId,outbound,return:back,metadata:{currencyCode:'INR'},fares:[
    {providerName:'Agent A', price:{total:6700,scope:'party'},handoffUrl:'https://www.wego.com/checkout'},
    {providerName:'Agent B', price:{total:50,currencyCode:'USD'}},
    {providerName:'Agent C', price:{total:300,scope:'per_passenger'}}]}
  const mock = fixture({WEGO_ACCESS_TOKEN:key}, ({url,method})=>{
    if (url.pathname.includes('/hotels/')) return {searchId:'hotels'}
    if (method==='POST') return {searchId:'search',siteCode:'IN'}
    if (url.pathname.includes('/trips/')) return detail
    if (url.pathname.endsWith('/search-link')) return {searchUrl:'https://www.wego.com/flights?search=example'}
    return {searchId:'search',currencyCode:'INR',metadata:{snapshotTripCount:5,snapshotFareCount:5},
      results:[
        {tripId,legs:[outbound,back],price:{total:6500,scope:'party'}},
        {legs:[outbound,back],price:{total:60,scope:'per_person'}},
        {legs:[outbound,back],price:{total:65,currencyCode:'USD'}},
        {legs:[outbound,{...back,from:'HKT'}],price:{total:75}},
        {legs:[outbound,{...back,departsAt:outbound.departsAt}],price:{total:70}}]}
  })
  const {quotes} = await mock.search()
  assert.equal(quotes.length,1)
  const [quote] = quotes
  assert.equal(quote.total,6700)
  assert.equal(quote.perAdult,undefined)
  assert.equal(quote.seller,'Agent A')
  assert.equal(quote.url,'https://www.wego.com/checkout')
  assert.equal(quote.linkType,'booking')
  assert.equal(quote.partial,false)
  assert.equal(quote.legs[0].departure,trip.start+'T02:10')
  assert.equal(quote.legs[0].minutes,200)
  assert.deepEqual(quote.airlines,['Example Air'])
  assert.deepEqual(quote.legs[1].flightNumbers,['EX 23'])
  const request=mock.calls.find(r=>r.url.pathname.includes('/trips/'))
  assert.equal(request.url.searchParams.get('currency'),'INR')
  assert.equal(request.url.searchParams.get('searchId'),'search')
  detail.fares[0].handoffUrl='https://wego.com@unrelated.invalid/checkout'
  const [fallback] = (await mock.search()).quotes
  assert.equal(fallback.linkType,'search')
  assert.equal(fallback.url,'https://www.wego.com/flights?search=example')
  detail.tripId='search:different'
  assert.deepEqual((await mock.search()).quotes,[])
})

test('multi-stop and open-jaw routes never send whole-stay or wrong return requests', async () => {
  const mock = fixture(config,()=>({}))
  const result = await mock.search({...trip,multiStop:true,returnAirport:'HKT'})
  assert.deepEqual(mock.calls,[])
  assert.equal(result.sources.every(s=>s.status==='unavailable'),true)
  await assert.rejects(mock.search({...trip,returnAirport:'<xx>'}),e=>e.status===400)
  await assert.rejects(mock.search({...trip,multiStop:1}),e=>e.status===400)
  await mock.search({...trip,returnAirport:'HKT'})
  assert(mock.calls.length>0)
  assert(mock.calls.every(c=>!c.url.pathname.includes('/flights/') && c.url.searchParams.get('engine')!=='google_flights'))
})

test('Wego keeps every valid seller on the three detailed flights and more than five schedules without extra lookups', async () => {
  const cards=Array.from({length:10},(_,i)=>{
    const legs=wegoRoute()
    legs[0].departsAt=trip.start+'T0'+i+':10:00+05:30'
    return {tripId:'search:'+i, price:{total:5000+i,scope:'party'}, legs}
  })
  const mock=fixture({WEGO_ACCESS_TOKEN:key}, ({url,method})=>{
    if (method==='POST') return {searchId:'search',siteCode:'IN'}
    if (url.pathname.endsWith('/search-link')) return {searchUrl:'https://www.wego.com/flights?search=fixture'}
    if (url.pathname.includes('/trips/')) {
      const tripId=decodeURIComponent(url.pathname.split('/').at(-1))
      const [outbound,back]=cards.find(c=>c.tripId===tripId).legs
      return {tripId,outbound,return:back,fares:Array.from({length:4},(_,j)=>({
        providerName:'Agent '+j, price:{total:6000+j,scope:'party'},
        handoffUrl:'https://www.wego.com/checkout?seller='+j
      }))}
    }
    return {searchId:'search',currencyCode:'INR',metadata:{snapshotTripCount:10,snapshotFareCount:40},results:cards}
  })
  const {quotes}=await mock.search({...trip,multiStop:true})
  assert.equal(mock.calls.filter(c=>c.url.pathname.includes('/trips/')).length,3)
  const polls=mock.calls.filter(c=>c.url.pathname.endsWith('/results'))
  assert.equal(polls.length,2)
  assert(polls.every(c=>c.url.searchParams.get('pageSize')==='50'))
  assert.equal(quotes.length,19)
  assert(quotes.slice(0,12).every(q=>!q.partial && q.linkType==='booking'))
  assert(quotes.slice(12).every(q=>q.partial && q.linkType==='search' && !q.seller))
  assert.equal(new Set(quotes.map(q=>q.legs[0].departure)).size,10)
  assert.equal(new Set(quotes.slice(0,12).map(q=>q.seller)).size,4)
  for (const row of quotes.slice(0,12)) {
    const sellerIndex=Number(new URL(row.url).searchParams.get('seller'))
    assert.equal(row.seller,'Agent '+sellerIndex)
    assert.equal(row.total,6000+sellerIndex)
  }
})

test('Skyscanner preserves seller coverage in its 50-row limit and gives complete fares priority', async () => {
  const route=skyRoute()
  const options=Array.from({length:60},(_,i)=>({
    price:{amount:String(2000+i),unit:'PRICE_UNIT_WHOLE',currency:'INR'},
    items:[{agentId:i===59?'rare':'main',deepLink:'https://agw.skyscnr.com/book/'+i}]
  }))
  options.unshift({price:{amount:'10',unit:'PRICE_UNIT_WHOLE',updateStatus:'PENDING'},items:[{agentId:'other'}]})
  const mock=fixture({SKYSCANNER_API_KEY:key},()=>({
    status:'RESULT_STATUS_COMPLETE',content:{results:{...route,
      agents:{rare:{name:'Another seller'},main:{name:'Main seller'},other:{name:'Awaiting price'}},
      itineraries:{a:{legIds:['out','back'],pricingOptions:options}}
    }}
  }))
  const {quotes}=await mock.search()
  assert.equal(mock.calls.length,1)
  assert.equal(quotes.length,50)
  assert(quotes.every(q=>!q.partial))
  assert.equal(quotes[0].total,2000)
  assert.equal(quotes.at(-1).seller,'Another seller')
  assert.equal(quotes.at(-1).total,2059)
  assert.equal(new Set(quotes.map(q=>q.id)).size,50)
})
