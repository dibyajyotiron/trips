import assert from 'node:assert/strict'
import test from 'node:test'
import { comparePrices, getFlightPrices, providerStatus, validateFlightTrip } from './providers.mjs'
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
  const options = { env, fetch, pause: async () => {} }
  return { calls, search: (input = trip, signal) => comparePrices(input, signal, options),
    flights: (input = trip, signal) => getFlightPrices(input, signal, options) }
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
  assert.match(Buffer.from(links['Google Flights'].searchParams.get('tfs'),'base64url').toString('latin1'), new RegExp(trip.start + '[^]*' + trip.end))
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

test('flight-only validation ignores rooms, defaults to the origin market, rejects wrong leg combinations and never calls hotels', async () => {
  const mock = fixture(config,()=>({}))
  assert.equal(validateFlightTrip({...trip,origin:'DXB'}).market,'AE')
  assert.equal(validateFlightTrip({...trip,origin:'NRT'}).market,'JP')
  assert.equal(validateFlightTrip({...trip,adults:9,rooms:5}).adults,9)
  for (const invalid of [{tripType:'other'},{tripType:'multi'},{tripType:'oneway'},{secondOrigin:'BOM'},
    {tripType:'multi',secondOrigin:'DEL',secondDestination:'DEL'},{scan:'true'},{market:'XX'},
    {tripType:'oneway',end:undefined,start:year+'-04-31'},{returnAirport:'HKT'}]) {
    await assert.rejects(mock.flights({...trip,...invalid}),e=>e.status===400)
  }
  assert.equal(mock.calls.length,0)
  const result = await mock.flights({...trip,origin:'LHR',currency:'GBP',passport:'private',notes:'private'})
  assert.equal(mock.calls.length,3)
  assert.equal(mock.calls.find(c=>c.body?.siteCode).body.siteCode,'GB')
  assert.equal(mock.calls.find(c=>c.body?.query).body.query.market,'UK')
  assert.equal(mock.calls.find(c=>c.url.hostname==='serpapi.com').url.searchParams.get('gl'),'gb')
  assert(!JSON.stringify(mock.calls).includes('private'))
  assert([...result.sources,...result.links].every(x=>x.kind==='flight'))
  const none=fixture({},()=>assert.fail('network'))
  const offline=await none.flights()
  assert.equal(none.calls.length,0)
  assert.equal(offline.links.length,3)
  assert(offline.sources.every(x=>x.status==='unconfigured'))
})

function googleFixture(type='return') {
  const one=type==='oneway', multi=type==='multi'
  const tag=one?'One way':multi?'Multi-city':'Round trip'
  const second={airline:'Sky',flight_number:'SK 42',
    departure_airport:{id:multi?'KUL':'BKK',time:trip.end+' 14:00'},
    arrival_airport:{id:multi?'DXB':'CCU',time:trip.end+' 20:00'}}
  const out={flights:[googleOutbound()],type:tag,price:2300,
    ...(one?{booking_token:'private-out'}:{departure_token:'private-out'})}
  const back={flights:[second],type:tag,price:2350,booking_token:'private-back'}
  const selected=one?[out]:[out,back]
  const booking_options=[
    {together:{book_with:'Best broker',price:2400,booking_request:{url:'https://evil.example/',post_data:'private-post'}}},
    {together:{book_with:'Example',price:2500}},{together:{book_with:'Example',price:2500}},
    {separate_tickets:true,together:{book_with:'Separate',price:4}},
    {together:{book_with:'Foreign',price:3,currency:'USD'}},
    {together:{book_with:'Per person',price:35,price_per_person:35}}
  ]
  const state={booking_options,selected_flights:selected}
  const mock=fixture({SERPAPI_KEY:key},({url})=>{
    const p=Object.fromEntries(url.searchParams)
    const data=p.booking_token?state:p.departure_token?{other_flights:[back]}:{best_flights:[out]}
    return {search_parameters:{...p,...(p.departure_token && state.echo)},...data}
  })
  return {...mock,state}
}

test('Google checks the selected two legs and each single-booking seller without exposing tokens or checkout data', async () => {
  const mock=googleFixture()
  mock.state.booking_options[0].together.baggage_prices=['1 free carry-on','1st checked bag: 30','<untrusted>']
  mock.state.selected_flights[0].flights[0].airplane='Airbus A321'
  const {quotes}=await mock.flights()
  assert.deepEqual(quotes[0].baggage,{cabin:'1 free carry-on',checked:'1st checked bag: 30'})
  assert.equal(quotes[1].baggage,undefined)
  assert.deepEqual(quotes[0].legs[0].aircraft,['Airbus A321'])
  assert.equal(mock.calls.length,3)
  assert(mock.calls.every(c=>c.url.searchParams.get('sort_by')==='2'))
  assert.equal(mock.calls[1].url.searchParams.get('departure_token'),'private-out')
  assert.equal(mock.calls[2].url.searchParams.get('booking_token'),'private-back')
  assert(!mock.calls[2].url.searchParams.has('departure_token'))
  assert.deepEqual(quotes.map(q=>[q.seller,q.total]),[['Best broker',2400],['Example',2500]])
  assert(quotes.every(q=>q.tripType==='return' && !q.partial && q.legs.length===2 && q.linkType==='search'))
  assert(!/private|evil|fixture-secret/.test(JSON.stringify(quotes)))
  mock.state.selected_flights=[mock.state.selected_flights[0],{flights:[googleOutbound()]}]
  const mismatch=await mock.flights()
  assert.deepEqual(mismatch.quotes.map(q=>[q.partial,q.seller]),[[true,undefined]])
})

test('matrix scans use at most two Google requests and only accept the return price tied to the selected outbound', async () => {
  const mock=googleFixture()
  const {quotes}=await mock.flights({...trip,scan:true})
  assert.equal(mock.calls.length,2)
  assert.deepEqual(quotes.map(q=>[q.legs.length,q.partial,q.total]),[[2,false,2350]])
  mock.state.echo={departure_token:'different'}
  const changed=await mock.flights({...trip,scan:true})
  assert.equal(changed.quotes[0].partial,true)
  assert.equal(changed.quotes[0].legs.length,1)
  const one=googleFixture('oneway')
  const direct=await one.flights({...trip,tripType:'oneway',end:undefined,scan:true})
  assert.equal(one.calls.length,1)
  assert.equal(direct.quotes[0].oneWay,true)
  assert.equal(direct.quotes[0].partial,false)
})

test('one-way supplier searches omit the return leg and keep only the correct complete schedules',async()=>{
  const input={...trip,tripType:'oneway',end:undefined}
  const google=googleFixture('oneway')
  const results=await google.flights(input)
  assert.equal(google.calls.length,2)
  assert(google.calls.every(c=>c.url.searchParams.get('type')==='2' && !c.url.searchParams.has('return_date')))
  const mock=fixture({SKYSCANNER_API_KEY:key,WEGO_ACCESS_TOKEN:key},({url,method})=>{
    if(url.hostname.includes('skyscanner')){
      const route=skyRoute(),pricingOptions=[{price:{amount:1000,unit:'PRICE_UNIT_WHOLE'},items:[{agentId:'x'}]}]
      return {status:'RESULT_STATUS_COMPLETE',content:{results:{...route,agents:{x:{name:'Sky A'}},
        itineraries:{valid:{legIds:['out'],pricingOptions},invalid:{legIds:['out','back'],pricingOptions}}}}}
    }
    const tripId='opaque-1',legs=wegoRoute().slice(0,1)
    if(method==='POST')return {searchId:'search',siteCode:'IN'}
    if(url.pathname.endsWith('/search-link'))return {}
    if(url.pathname.includes('/trips/'))return {tripId,outbound:legs[0],fares:[{providerName:'Wego A',price:{total:900}}]}
    return {searchId:'search',currencyCode:'INR',metadata:{snapshotTripCount:2,snapshotFareCount:2},
      results:[{tripId,legs,price:{total:850}},{tripId:'wrong',legs:wegoRoute(),price:{total:22}}]}
  })
  const {quotes}=await mock.flights(input)
  assert.equal(mock.calls[0].body.query.queryLegs.length,1)
  assert(!('toDate' in mock.calls[1].body))
  assert.deepEqual(quotes.map(q=>q.total),[900,1000])
  assert([...quotes,...results.quotes].every(q=>q.tripType==='oneway' && q.oneWay &&
    !q.end && q.legs.length===1 && !q.partial))
})

test('multi-city sends both distinct airport pairs to Google and Skyscanner and never substitutes a Wego return',async()=>{
  const input={...trip,tripType:'multi',secondOrigin:'KUL',secondDestination:'DXB'}
  const google=googleFixture('multi')
  const {quotes}=await google.flights(input)
  assert.equal(quotes.length,2)
  for(const {url} of google.calls){
    assert.equal(url.searchParams.get('type'),'3')
    assert(!url.searchParams.has('outbound_date') && !url.searchParams.has('return_date'))
    assert.deepEqual(JSON.parse(url.searchParams.get('multi_city_json'))[1],
      {departure_id:'KUL',arrival_id:'DXB',date:trip.end})
  }
  const mock=fixture({WEGO_ACCESS_TOKEN:key,SKYSCANNER_API_KEY:key},()=>{
    const route=skyRoute()
    route.places.c={iata:'KUL'}
    route.places.d={iata:'DXB'}
    route.legs.next={...route.legs.back,originPlaceId:'c',destinationPlaceId:'d'}
    const pricingOptions=[{price:{amount:4000,unit:'PRICE_UNIT_WHOLE'},items:[{agentId:'x'}]}]
    return {status:'RESULT_STATUS_COMPLETE',content:{results:{...route,
      itineraries:{ok:{legIds:['out','next'],pricingOptions},wrong:{legIds:['out','back'],pricingOptions}}}}}
  })
  const sky=await mock.flights(input)
  assert.equal(mock.calls.length,1)
  const second=mock.calls[0].body.query.queryLegs[1]
  assert.equal(second.originPlaceId.iata,'KUL')
  assert.equal(second.destinationPlaceId.iata,'DXB')
  assert.equal(sky.sources.find(s=>s.id==='wego').status,'unavailable')
  assert.equal(sky.quotes.length,1)
  assert([...quotes,...sky.quotes].every(q=>q.tripType==='multi' && q.secondOrigin==='KUL' &&
    q.secondDestination==='DXB' && !q.partial && q.legs.length===2))
})

test('dedicated Wego search expands twelve cheapest eligible trips, keeping all sellers and reusing one search',async()=>{
  const cards=Array.from({length:15},(_,i)=>{
    const legs=wegoRoute()
    legs[0].departsAt=trip.start+'T01:'+String(i).padStart(2,'0')+':00+05:30'
    return {tripId:'opaque-'+i,legs,price:{total:4000+i}}
  })
  const mock=fixture({WEGO_ACCESS_TOKEN:key},({url,method})=>{
    if(method==='POST')return {searchId:'search',siteCode:'IN'}
    if(url.pathname.endsWith('/search-link'))return {}
    if(url.pathname.includes('/trips/')){
      const tripId=url.pathname.split('/').at(-1)
      const [outbound,back]=cards.find(c=>c.tripId===tripId).legs
      return {tripId,outbound,return:back,fares:Array.from({length:6},(_,i)=>({price:{total:6000+i},providerName:'Agent '+i}))}
    }
    return {searchId:'search',currencyCode:'INR',metadata:{snapshotTripCount:15,snapshotFareCount:90},
      results:[{...cards[0],price:{total:5,scope:'per_person'}},...cards.slice().reverse(),cards[0]]}
  })
  const {quotes}=await mock.flights()
  assert.equal(mock.calls.filter(c=>c.method==='POST').length,1)
  assert.equal(mock.calls.filter(c=>c.url.pathname.includes('/trips/')).length,12)
  assert.equal(quotes.filter(q=>!q.partial).length,72)
  assert.equal(quotes.filter(q=>q.partial).length,3)
  assert.equal(quotes[0].legs[0].departure,trip.start+'T01:00')
  mock.calls.length=0
  await mock.flights({...trip,scan:true})
  assert.equal(mock.calls.filter(c=>c.url.pathname.includes('/trips/')).length,1)
  assert(!mock.calls.some(c=>c.url.pathname.endsWith('/search-link')))
})

test('Wego creation meters report capacity, hide headers and pause only future searches after the last accepted create',async()=>{
  const headers={
    'RateLimit-Policy':'"user";q=300;w=60, "createFlightSearch";q=10;w=60, "createFlightSearch-hour";q=100;w=3600',
    'RateLimit':'"user";r=299;t=51, "createFlightSearch";r=8;t=51, "createFlightSearch-hour";r=97;t=3000',
    'X-Private':key
  }
  const mock=fixture({WEGO_ACCESS_TOKEN:key},({method})=>method==='POST' ?
    Response.json({searchId:'search',siteCode:'IN'},{headers}) :
    {searchId:'search',currencyCode:'INR',metadata:{snapshotTripCount:1,snapshotFareCount:1},
      results:[{legs:wegoRoute(),price:{total:5000}}]})
  const input={...trip,scan:true}
  const first=await mock.flights(input)
  assert.equal(first.wegoWaitMs,0)
  assert(!JSON.stringify(first).includes(key))
  headers.RateLimit='"user";r=290;t=51, "createFlightSearch";r=0;t=15, "createFlightSearch-hour";t=120;r=0'
  const last=await mock.flights(input)
  assert.equal(last.quotes.length,1)
  assert.equal(last.wegoWaitMs,120000)
  const count=mock.calls.length
  const held=await mock.flights(input)
  assert.equal(mock.calls.length,count)
  assert.equal(held.wegoWaitMs,120000)
  assert.equal(held.sources.find(s=>s.id==='wego').status,'error')
  const multi=await mock.flights({...input,tripType:'multi',secondOrigin:'KUL',secondDestination:'DXB'})
  assert(!('wegoWaitMs' in multi))
})

test('Wego 429 reports the longer of the exhausted window and Retry-After, with no retry or cross-session cooldown',async()=>{
  const input={...trip,scan:true}
  for(const [headers,expected] of [
    [{'Retry-After':'99',RateLimit:'"createFlightSearch";r=0;t=17'},99000],
    [{RateLimit:'"createFlightSearch";r=0;t=17'},17000],
    [{'RateLimit-Policy':'"createFlightSearch-hour";q=100;w=3600',RateLimit:'"createFlightSearch-hour";r=0'},3600000],
    [{'Retry-After':'999999'},86400000],
    [{RateLimit:'"createFlightSearch";r=0;t=invalid'},60000]
  ]){
    const mock=fixture({WEGO_ACCESS_TOKEN:key},()=>new Response(key,{status:429,headers}))
    for(let i=0;i<2;i++){
      const result=await mock.flights(input)
      const source=result.sources.find(s=>s.id==='wego')
      assert.equal(source.status,'error')
      assert.match(source.note,/limit/)
      assert.equal(result.wegoWaitMs,expected)
      assert(!JSON.stringify(result).includes(key))
    }
    assert.equal(mock.calls.length,1)
  }
})

test('unrelated or missing headers omit the Wego hint and planner responses keep their existing shape', async()=>{
  const mock=fixture({WEGO_ACCESS_TOKEN:key},()=>Response.json({searchId:'search'},{
    headers:{RateLimit:'"user";r=2;t=1, "createHotelSearch";r=0;t=59, "createFlightSearch";r=-1;t=5'}
  }))
  assert(!('wegoWaitMs' in (await mock.flights())))
  const regular=fixture({WEGO_ACCESS_TOKEN:key},()=>Response.json({searchId:'search'},{
    headers:{RateLimit:'"createFlightSearch";r=3;t=20'}
  }))
  assert(!('wegoWaitMs' in (await regular.search())))
})

test('one-way comparison keeps the same connecting flight and every seller across the three suppliers', async()=>{
  const input={...trip,destination:'DXB',start:year+'-01-20',currency:'AED',market:'IN',tripType:'oneway',end:undefined}
  const time=hour=>input.start+'T'+hour+':00'
  const google={type:'One way',price:900,booking_token:'private-value',total_duration:510,flights:[
    {airline:'Example',flight_number:'6E 15',departure_airport:{id:'CCU',time:time('07')},arrival_airport:{id:'BOM',time:time('10')}},
    {airline:'Example',flight_number:'6E 55',departure_airport:{id:'BOM',time:time('11')},arrival_airport:{id:'DXB',time:time('14')}}
  ]}
  const leg={from:'CCU',to:'DXB',departsAt:time('07'),arrivesAt:time('14'),stops:1,durationMinutes:510,
    airlines:['6E'],airlinesDetail:[{name:'Example'}],segments:[{flightNumber:15,to:'BOM'},{flightNumber:'55',to:'DXB'}]}
  const skyLeg={originPlaceId:'a',destinationPlaceId:'b',stopCount:1,durationInMinutes:510,
    departureDateTime:time('07'),arrivalDateTime:time('14'),segmentIds:['first','last']}
  const mock=fixture(config,({url,method})=>{
    if(url.hostname==='serpapi.com'){
      const search_parameters=Object.fromEntries(url.searchParams)
      return {search_parameters,...(search_parameters.booking_token?
        {selected_flights:[google],booking_options:[{together:{price:900,book_with:'Agent X',option_title:'Economy Saver'}},
          {together:{price:900,book_with:'Agent X',option_title:'Economy Flex'}},
          {together:{price:960,book_with:'Example',option_title:'https://evil.invalid'}}]}:
        {best_flights:[google]})}
    }
    if(url.hostname.includes('skyscanner'))return {status:'RESULT_STATUS_COMPLETE',content:{results:{
      places:{a:{iata:'CCU'},b:{iata:'DXB'},c:{iata:'BOM'}},carriers:{ex:{name:'Example',iata:'6E'}},
      segments:{first:{marketingCarrierId:'ex',marketingFlightNumber:'15',destinationPlaceId:'c'},
        last:{marketingCarrierId:'ex',marketingFlightNumber:'6E 55',destinationPlaceId:'b'}},
      legs:{out:skyLeg},agents:{a:{name:'Agent Y'},b:{name:'Example'}},
      itineraries:{one:{legIds:['out'],pricingOptions:['a','b'].map((agentId,i)=>({
        items:[{agentId}],price:{unit:'PRICE_UNIT_CENTI',amount:String(88000+i*5000)},
        transferType:i?'TRANSFER_TYPE_PROTECTED_SELF_TRANSFER':'TRANSFER_TYPE_SELF_TRANSFER'
      }))}}
    }}}
    if(method==='POST')return {searchId:'search',siteCode:'IN'}
    if(url.pathname.endsWith('/search-link'))return {}
    if(url.pathname.includes('/trips/'))return {tripId:'one',outbound:leg,fares:[
      {providerName:'Agent Z',price:{total:890},refundable:false},{providerName:'Example',price:{total:970},refundable:true}]}
    return {searchId:'search',currencyCode:'AED',metadata:{snapshotTripCount:1,snapshotFareCount:2},
      results:[{tripId:'one',legs:[leg],price:{total:890}}]}
  })
  const {quotes}=await mock.flights(input)
  assert.deepEqual(quotes.map(q=>[q.provider,q.seller,q.total]),[
    ['Skyscanner','Agent Y',880],['Wego','Agent Z',890],['Google','Agent X',900],
    ['Google','Agent X',900],['Skyscanner','Example',930],['Google','Example',960],['Wego','Example',970]
  ])
  assert.deepEqual(quotes.map(q=>q.fareLabel),['Unprotected self-transfer','Non-refundable','Economy Saver',
    'Economy Flex','Agency-protected self-transfer',undefined,'Refundable'])
  for(const q of quotes){
    assert(q.currency==='AED' && q.adults===2 && q.market==='IN' && !q.partial && q.oneWay)
    const {segments,layovers,...leg}=q.legs[0]
    assert.deepEqual(leg,{from:'CCU',to:'DXB',departure:time('07'),arrival:time('14'),stops:1,minutes:510,
      via:['BOM'],airlines:['Example'],flightNumbers:['6E 15','6E 55'],carrierCode:'6E'})
    if(q.provider==='Google'){
      assert.deepEqual(layovers,[{airport:'BOM',minutes:60}])
      assert.equal(segments[1].flightNumber,'6E 55')
    } else assert.equal(segments,undefined)
  }
  assert.equal(mock.calls.length,8)
  assert(!JSON.stringify(quotes).includes('private-value'))
})

test('Google includes hidden and unselectable schedules, keeps every bound return without extra seller searches', async()=>{
  const out={type:'Round trip',price:2100,flights:[googleOutbound()],departure_token:'out'}
  const back=(time,price,token)=>({type:'Round trip',price,booking_token:token,
    flights:[{airline:'Example',flight_number:'EX 55',
      departure_airport:{id:'BKK',time:trip.end+' '+time},arrival_airport:{id:'CCU',time:trip.end+' 23:00'}}]})
  const first=back('11:10',2200,'one')
  let fail=false
  const mock=fixture({SERPAPI_KEY:key},({url})=>{
    const p=Object.fromEntries(url.searchParams)
    if(p.booking_token && fail) throw Error('expired')
    return {search_parameters:p,...(p.booking_token?
      {selected_flights:[out,first],booking_options:[{together:{book_with:'Seller',price:2220}}]}:
      p.departure_token?{best_flights:[first],other_flights:[back('17:30',2310,'two'),back('20:00',2410)]}:
      {best_flights:[out],other_flights:[{flights:[googleOutbound('10:00')],price:1900}]})}
  })
  const {quotes}=await mock.flights()
  assert.deepEqual(quotes.map(q=>[q.total,q.seller,q.legs[1]?.departure,q.partial]),[
    [2220,'Seller',trip.end+'T11:10',false],[2310,undefined,trip.end+'T17:30',false],
    [2410,undefined,trip.end+'T20:00',false],[1900,undefined,undefined,true]
  ])
  assert.equal(mock.calls.length,3)
  assert(mock.calls.slice(0,2).every(c=>c.url.searchParams.get('show_hidden')==='true'))
  assert.equal(mock.calls[2].url.searchParams.get('booking_token'),'one')
  fail=true
  assert.deepEqual((await mock.flights()).quotes.map(q=>q.total),[2200,2310,2410,1900])
  assert.equal(mock.calls.length,6)
})

test('Google keeps a valid one-way price without making a booking lookup for a missing token',async()=>{
  const mock=fixture({SERPAPI_KEY:key},({url})=>({search_parameters:Object.fromEntries(url.searchParams),
    other_flights:[{flights:[googleOutbound()],price:2250,type:'One way'}]}))
  const {quotes}=await mock.flights({...trip,tripType:'oneway',end:undefined})
  assert.equal(mock.calls.length,1)
  assert.deepEqual(quotes.map(q=>[q.total,q.linkType,q.seller,q.partial]),[[2250,'search',undefined,false]])
})

test('a failed follow-up poll retains earlier Wego and Skyscanner schedules as previews only',async()=>{
  let seen=false
  const mock=fixture({WEGO_ACCESS_TOKEN:key,SKYSCANNER_API_KEY:key},({url,method})=>{
    if(url.hostname.includes('skyscanner')){
      if(method==='POST' && url.pathname.endsWith('create')){
        return {sessionToken:'ss',status:'RESULT_STATUS_INCOMPLETE',content:{results:{
          ...skyRoute(),itineraries:{one:{legIds:['out','back'],pricingOptions:[
            {items:[{}],price:{amount:'4100',unit:'PRICE_UNIT_WHOLE'}}
          ]}}
        }}}
      }
      throw Error('poll failed')
    }
    if(method==='POST')return {searchId:'search'}
    if(seen)throw Error('poll failed')
    seen=true
    return {searchId:'search',currencyCode:'INR',metadata:{snapshotTripCount:1,snapshotFareCount:3},
      results:[{tripId:'one',legs:wegoRoute(),price:{total:4300}}]}
  })
  const {quotes,sources}=await mock.flights()
  assert.equal(mock.calls.length,5)
  assert.deepEqual(quotes.map(q=>[q.provider,q.total,q.partial]),[['Skyscanner',4100,true],['Wego',4300,true]])
  assert.equal(sources.filter(s=>s.note.startsWith('Previews only')).length,2)
})

test('a full search retains more than 150 seller prices and prioritizes distinct schedules under its cap',async()=>{
  const options=Array.from({length:1001},(_,i)=>({items:[{agentId:'agent'}],price:{unit:'PRICE_UNIT_WHOLE',amount:1800+i}}))
  const route=skyRoute()
  route.legs.later={...route.legs.out,departureDateTime:{year,month:2,day:1,hour:12,minute:15}}
  const mock=fixture({SKYSCANNER_API_KEY:key},()=>({status:'RESULT_STATUS_COMPLETE',content:{results:{
    ...route,agents:{agent:{name:'Example'}},itineraries:{
      a:{legIds:['out','back'],pricingOptions:options},b:{legIds:['later','back'],pricingOptions:[options.at(-1)]}
    }
  }}}))
  const {quotes,sources}=await mock.flights()
  assert.equal(mock.calls.length,1)
  assert.equal(quotes.length,1000)
  assert.equal(quotes.at(-1).legs[0].departure,trip.start+'T12:15')
  assert.match(sources.find(s=>s.id==='skyscanner').note,/1000 of 1002/)
})

test('nearby airports are opt-in and apply only to the supported side of the Skyscanner query', async()=>{
  assert.equal(validateFlightTrip({...trip,nearDestination:true}).nearDestination,true)
  assert.ok(!('nearOrigin' in validateFlightTrip({...trip,nearOrigin:false})))
  for(const bad of [{nearOrigin:1},{nearDestination:'yes'},{tripType:'multi',nearOrigin:true,secondOrigin:'NRT',secondDestination:'JFK'}])
    assert.throws(()=>validateFlightTrip({...trip,...bad}))
  const results=skyRoute()
  results.places.a.iata='XYZ'
  results.legs.out.segmentIds=['a','b']
  results.legs.out.stopCount=1
  results.places.via={iata:'BOM'}
  results.segments={
    a:{marketingCarrierId:'EX',marketingFlightNumber:'12',originPlaceId:'a',destinationPlaceId:'via',
      departureDateTime:results.legs.out.departureDateTime,arrivalDateTime:trip.start+'T11:00'},
    b:{marketingCarrierId:'EX',marketingFlightNumber:'13',originPlaceId:'via',destinationPlaceId:'b',
      departureDateTime:trip.start+'T12:15',arrivalDateTime:results.legs.out.arrivalDateTime}
  }
  const price=pricingOptionFare=>({price:{amount:'40500',unit:'PRICE_UNIT_CENTI'},items:[{}],pricingOptionFare})
  results.itineraries={a:{legIds:['out','back'],pricingOptions:[price({cabinBaggage:{assessment:'ASSESSMENT_INCLUDED',
    weight:'7 kg',pieces:1},checkedBaggage:{assessment:'ASSESSMENT_FEE'}}),price({checkedBaggage:{assessment:'ASSESSMENT_UNKNOWN'}})]}}
  const mock=fixture({SKYSCANNER_API_KEY:key},()=>({status:'RESULT_STATUS_COMPLETE',content:{results}}))
  assert.equal((await mock.flights(trip)).quotes.length,0)
  const {quotes}=await mock.flights({...trip,nearOrigin:true,nearDestination:true})
  assert.equal(mock.calls[1].body.query.nearbyAirports,true)
  assert.equal(quotes.length,2)
  assert.equal(quotes[0].origin,trip.origin)
  assert.equal(quotes[0].legs[0].from,'XYZ')
  assert.equal(quotes[0].legs[1].to,'XYZ')
  assert.equal(quotes[0].nearOrigin,true)
  assert.equal(quotes[0].nearDestination,undefined)
  assert.deepEqual(quotes[0].legs[0].layovers,[{airport:'BOM',minutes:75}])
  assert.deepEqual(quotes[0].baggage,{cabin:'1 piece · 7 kg',checked:'Extra fee'})
  assert.equal(quotes[1].baggage,undefined)
  results.places.b.iata='HKT'
  assert.equal((await mock.flights({...trip,nearOrigin:true,nearDestination:true})).quotes.length,0)
  const disabled=fixture({SKYSCANNER_API_KEY:key},()=>assert.fail('invalid party reached provider'))
  await disabled.flights({...trip,adults:9})
  assert.equal(disabled.calls.length,0)
})

test('Wego detail view keeps each fare’s bags separate and calculates a same-airport overnight connection',async()=>{
  const input={...trip,tripType:'oneway',end:undefined}
  const tomorrow=year+'-02-02'
  const via={code:'DEL'},from={code:trip.origin},to={code:trip.destination}
  const airline={name:'Example Air',code:'EX',logoUrl:'https://example.invalid/private'}
  const departsAt=trip.start+'T20:00:00+05:30',arrivesAt=tomorrow+'T07:30:00+07:00'
  const segments=[
    {from,to:via,departsAt,arrivesAt:trip.start+'T22:00:00+05:30',airline,flightNumber:'EX101',aircraft:'A320',transportType:'FLIGHT'},
    {from:via,to,departsAt:tomorrow+'T02:00:00+05:30',arrivesAt,airline,flightNumber:'EX102',aircraft:'Boeing 737'}
  ]
  const detail={tripId:'trip',legs:[{from,to,departsAt,arrivesAt,stops:1,durationMinutes:600,segments}],
    fares:[{price:{total:4100},provider:{name:'Agency'},baggage:{checked:'2 × 23 kg',cabin:'7 kg'}},
      {price:{total:4200},provider:{name:'Other'},baggage:{checked:'<bad>'}}]}
  const mock=fixture({WEGO_ACCESS_TOKEN:key},({url,method})=>{
    if(method==='POST')return {searchId:'s'}
    if(url.pathname.includes('/trips/')){assert.equal(url.searchParams.get('view'),'detail');return detail}
    if(url.pathname.endsWith('/search-link'))return {}
    return {searchId:'s',currencyCode:'INR',metadata:{snapshotFareCount:2,snapshotTripCount:1},
      results:[{tripId:'trip',legs:[wegoRoute()[0]],price:{total:4100}}]}
  })
  const {quotes}=await mock.flights(input)
  assert.equal(quotes.length,2)
  assert.equal(quotes[0].seller,'Agency')
  assert.deepEqual(quotes[0].baggage,{cabin:'7 kg',checked:'2 × 23 kg'})
  assert.equal(quotes[1].baggage,undefined)
  const l=quotes[0].legs[0]
  assert.deepEqual(l.aircraft,['A320','Boeing 737'])
  assert.deepEqual(l.layovers,[{airport:'DEL',minutes:240}])
  assert.equal(l.segments[1].minutes,240)
  assert.equal(l.segments[0].carrierCode,'EX')
  assert.doesNotMatch(JSON.stringify(quotes),/private|bad/)
  segments[0].transportType='BUS'
  assert.equal((await mock.flights(input)).quotes.length,0)
})
