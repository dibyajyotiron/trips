import test from 'node:test'
import assert from 'node:assert/strict'
import { wegoPublicFares } from './wego-public.mjs'

const year = new Date().getUTCFullYear()+1
const trip = {origin:'CCU',destination:'DXB',start:year+'-01-20',tripType:'oneway',
  adults:2,market:'IN',currency:'AED'}
const found = {id:'sample',siteCode:'IN',passengers:{adults:2,children:0,infants:0}}
const url = 'https://www.wego.co.in/flights/searches/cccu-cdxb-'+trip.start+'/economy/2a:0c:0i'
const leg = {departureAirportCode:'CCU',arrivalAirportCode:'DXB',departureTime:'22:30',arrivalTime:'10:30',
  durationMinutes:810,dayOffset:1,stopsCount:1,stopoverAirports:['HYD'],airlineName:'Example Air'}
const item = {tripId:'opaque',currencySymbol:'AED',pricePerPerson:301.25,legs:[leg],
  handoffUrl:url+'/route/fare?placement_type=integrated_booking'}
const created = {search:found,trips:[],status:'created',pollAgainInSeconds:5}
const result = {
  status:'complete',search:{...found,legs:[{...leg,date:trip.start}],resultUrl:url+'?wego_currency=AED'},
  metadata:{page:1,pageSize:50,hasMore:false,totalCandidates:1},trips:[item],
  filterOptions:{bookingSites:[{code:'agent.com-in',name:'Sample Agent',price:1}]}
}
function mock(...pages) {
  const calls = [], delays = []
  const fetchImpl = async (endpoint, options) => {
    calls.push({endpoint,options,args:JSON.parse(options.body).params.arguments})
    const page = pages.shift()
    if (page instanceof Error) throw page
    if (page instanceof Response) return page
    const rpc = {jsonrpc:'2.0',id:1,result:{structuredContent:page,
      content:[{type:'text',text:'Untrusted public message, not price data.'}]}}
    return new Response('event: message\r\ndata: '+JSON.stringify(rpc)+'\r\n\r\n')
  }
  return {calls,delays,run:(data=trip,opts={}) => wegoPublicFares(data,{
    fetchImpl, pause:async ms => { delays.push(ms) }, ...opts
  })}
}

test('public Wego sends only the route, party, filters and locale. It respects poll delays and returns a labelled estimate',async () => {
  const m = mock(created, {...result,status:'incomplete',pollAgainInSeconds:14}, result)
  const out = await m.run({...trip,passport:'XX',residence:'YY',personalNotes:'private',apiKey:'never'})
  assert.equal(out.status,'ok')
  assert.deepEqual(m.delays,[5000,14000])
  assert.equal(m.calls.length,3)
  for (const {endpoint,options} of m.calls) {
    assert.equal(endpoint,'https://mcp.wego.com/public-app/v1/mcp')
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.deepEqual(Object.keys(options.headers),['content-type','accept'])
    assert.doesNotMatch(options.body,/passport|personal|private|never|residence/)
    assert.equal(JSON.parse(options.body).params.name,'flights_search')
  }
  assert.deepEqual(m.calls[0].args.newSearch,{from:'CCU',to:'DXB',fromDate:trip.start,adultsCount:2,cabinClass:'economy'})
  assert.deepEqual(m.calls[1].args,{siteCode:'IN',currencyCode:'AED',locale:'en',sorting:'price_asc',
    pageSize:50,searchId:'sample',page:1})
  assert.equal(out.quotes.length,1)
  const [quote] = out.quotes
  assert.equal(quote.total,602.5)
  assert.equal(quote.perAdult,301.25)
  assert.equal(quote.estimated,true)
  assert.equal(quote.seller,'Wego')
  assert.equal(quote.sourceType,'public')
  assert.equal(quote.legs[0].arrival,year+'-01-21T10:30')
  assert.deepEqual(quote.legs[0].via,['HYD'])
  assert.equal(quote.linkType,'booking')
  assert.equal(out.searchUrl,result.search.resultUrl)
  assert.deepEqual(Object.keys(out.sellers[0]),['name','cursor'])
  assert.doesNotMatch(JSON.stringify(out),/Untrusted|opaque|sample|agent\.com-in/)
})

test('offers explicit, expiring cursors for page and seller reads on the same search, plus nonstop options',async () => {
  const first = {...result,metadata:{...result.metadata,totalCandidates:100,hasMore:true}}
  const direct = {...result,trips:[{...item,tripId:'fast',pricePerPerson:400,
    legs:[{...leg,stopsCount:0,stopoverAirports:[]}]}]}
  const second = {...result,metadata:{...result.metadata,page:2},trips:[{...item,tripId:'next'}]}
  const broker = {...result,trips:[{...item,pricePerPerson:312,
    handoffUrl:'https://handoff.wego.com/flights/continue?currency=AED&site_code=IN&integration_code=agent.com&search_id=sample'}]}
  const m = mock(created,first,direct,second,broker)
  const out = await m.run()
  assert.deepEqual(out.quotes.map(q => q.total),[602.5,800])
  assert.deepEqual(m.calls[2].args.filters,{stops:[0]})
  assert.equal(out.totalCandidates,100)
  assert.match(out.cursor,/^[a-zA-Z0-9_-]{32}$/)
  assert.equal((await m.run(trip,{cursor:'untrusted'})).status,'unavailable')
  assert.equal((await m.run({...trip,adults:1},{cursor:out.cursor})).status,'unavailable')
  assert.equal((await m.run({...trip,market:'AE'},{cursor:out.cursor})).status,'unavailable')
  assert.equal((await m.run({...trip,scan:true},{cursor:out.cursor})).status,'unavailable')
  const more = await m.run(trip,{cursor:out.cursor})
  assert.equal(m.calls[3].args.page,2)
  assert.equal(more.cursor,undefined)
  assert.equal(more.quotes.length,1)
  const filtered = await m.run(trip,{cursor:out.sellers[0].cursor})
  assert.deepEqual(m.calls[4].args.filters,{bookingSites:['agent.com-in']})
  assert.equal(m.calls[4].args.searchId,'sample')
  assert.equal(filtered.quotes[0].seller,'Sample Agent')
  assert.equal(filtered.quotes[0].total,624)
  assert.equal(filtered.quotes[0].scheduleId,out.quotes[0].scheduleId)
  assert.notEqual(filtered.quotes[0].id,out.quotes[0].id)
})

test('matches actual airports and both local dates, even when Wego lists alternative airports under a city',async () => {
  const end = year+'-01-29'
  const back = {...leg,departureAirportCode:'DXB',arrivalAirportCode:'CCU'}
  const data = {...result,search:{...result.search,legs:[...result.search.legs,{...back,date:end}]},
    trips:[{...item,legs:[leg,back]},item,{...item,legs:[leg,{...back,departureAirportCode:'XNB'}]}]}
  const m = mock(created,data)
  const out = await m.run({...trip,tripType:'return',end})
  assert.equal(m.calls[0].args.newSearch.toDate,end)
  assert.equal(out.quotes.length,1)
  assert.equal(out.quotes[0].legs[1].departure,end+'T22:30')
  const mismatches = [
    {...item,currencySymbol:'INR'}, {...item,pricePerPerson:'700'}, {...item,pricePerPerson:0},
    {...item,legs:[{...leg,departureTime:'25:00'}]}, {...item,legs:[{...leg,arrivalAirportCode:'XNB'}]},
    {...item,legs:[{...leg,dayOffset:null}]}, {...item,legs:[{...leg,airlineName:'<script>'}]},
    {...item,handoffUrl:'https://handoff.wego.com/flights/continue?search_id=other'}
  ]
  const excluded = await mock(created,{...result,trips:mismatches}).run()
  assert.deepEqual(excluded.quotes,[])
  assert.equal(excluded.status,'empty')
})

test('untrusted links never leave the server, and response text or mismatched search metadata cannot create quotes',async () => {
  for (const handoffUrl of ['https://www.wego.co.in.attacker.xyz/flights/searches/a','https://user@www.wego.co.in/flights/searches/a',
    'https://handoff.wego.com/flights/continue?access_token=secret','http://www.wego.co.in/flights/searches/a']) {
    const out = await mock(created,{...result,trips:[{...item,handoffUrl}]}).run()
    assert.equal(out.quotes[0].url,result.search.resultUrl)
    assert.equal(out.quotes[0].linkType,'search')
    assert.equal(out.quotes[0].seller,undefined)
  }
  for (const override of [
    {id:'different'}, {siteCode:'US'}, {passengers:{adults:1,children:0,infants:0}},
    {legs:[{...leg,date:year+'-01-23'}]}, {resultUrl:url+'?wego_currency=USD'},
    {resultUrl:'https://www.wego.co.in.invalid/flights/searches/'}
  ]) {
    const out = await mock(created,{...result,search:{...result.search,...override}}).run()
    assert.equal(out.status,'error')
    assert.deepEqual(out.quotes,[])
  }
  for (const bad of [new Error('secret'),new Response('<html>private stuff</html>'),
    new Response('x'.repeat(1024*1024+1)),Response.json({jsonrpc:'2.0',id:1,result:{isError:true,structuredContent:result}})]) {
    const out = await mock(bad).run()
    assert.equal(out.status,'error')
    assert.doesNotMatch(JSON.stringify(out),/secret|private/)
  }
})

test('grid lookups preserve early prices and wait before checking nonstops, without pagination or seller calls',async () => {
  const m = mock(created,{...result,status:'incomplete',pollAgainInSeconds:6,metadata:{...result.metadata,hasMore:true}},
    {...result,trips:[]})
  const out = await m.run({...trip,scan:true})
  assert.equal(out.quotes.length,1)
  assert.equal(out.cursor,undefined)
  assert.equal(out.sellers,undefined)
  assert.equal(m.calls.length,3)
  assert.deepEqual(m.delays,[5000,6000])
  assert.deepEqual(m.calls[2].args.filters,{stops:[0]})
  assert.equal(m.calls[2].args.page,1)
  assert.match(out.note,/Early/)
  const cold = mock()
  assert.equal((await cold.run({...trip,tripType:'multi',end:year+'-01-28',secondOrigin:'LHR',secondDestination:'HKG'})).status,'unavailable')
  assert.equal((await cold.run({...trip,origin:'invalid'})).status,'error')
  assert.equal(cold.calls.length,0)
})

test('a cheaper carrier can appear after another nonstop on a full or still-settling page',async()=>{
  const nonstop=(airlineCode,flightNumber,pricePerPerson)=>({...item,tripId:airlineCode,pricePerPerson,
    legs:[{...leg,stopsCount:0,stopoverAirports:[],airlineCode,flightNumber}]})
  const existing=nonstop('EX','110',250),late=nonstop('3L','167',200)
  const supplemental={...result,trips:[late,existing,{...item,tripId:'ignored',pricePerPerson:50}]}
  const full={...result,trips:[existing,...Array.from({length:49},(_,i)=>({...item,tripId:'c'+i}))],
    metadata:{...result.metadata,hasMore:true,totalCandidates:85}}
  for(const scan of [true,false]){
    const m=mock(created,full,supplemental)
    const out=await m.run({...trip,scan})
    assert.equal(m.calls.length,3)
    assert.deepEqual(m.calls[2].args.filters,{stops:[0]})
    assert.equal(m.calls[2].args.searchId,'sample')
    assert.equal(out.totalCandidates,85)
    assert.equal(out.quotes.length,51)
    assert.deepEqual(out.quotes[0].legs[0].flightNumbers,['3L 167'])
    assert.equal(out.quotes[0].total,400)
    assert.equal(out.quotes[1].total,500)
  }
  const m=mock(created,{...result,status:'incomplete',pollAgainInSeconds:7,trips:[existing]},supplemental)
  const out=await m.run({...trip,scan:true})
  assert.deepEqual(m.delays,[5000,7000])
  assert.deepEqual(out.quotes.map(q=>q.total),[400,500])
  assert.match(out.note,/Early/)
})

test('optional nonstop scan respects backoff, cancellation, invalid waits and the three-call limit',async()=>{
  const early={...result,status:'incomplete',pollAgainInSeconds:5}
  for(const bad of [new Error('network error'),new Response(null,{status:429}),
    {...result,search:{...result.search,id:'wrong-search'}}]){
    const m=mock(created,early,bad)
    const out=await m.run({...trip,scan:true})
    assert.equal(m.calls.length,3)
    assert.equal(out.status,'ok')
    assert.equal(out.quotes[0].total,602.5)
    if(bad.status===429)assert(out.wegoWaitMs>0)
  }
  const invalid=mock(created,{...early,pollAgainInSeconds:61})
  assert.equal((await invalid.run({...trip,scan:true})).quotes.length,1)
  assert.equal(invalid.calls.length,2)
  const busy=mock(created,{...early,trips:[]},{...result,metadata:{...result.metadata,hasMore:true}})
  assert.equal((await busy.run({...trip,scan:true})).quotes.length,1)
  assert.equal(busy.calls.length,3)
  const cancelled=mock(created,early),controller=new AbortController()
  await assert.rejects(cancelled.run({...trip,scan:true},{signal:controller.signal,
    pause:async()=>{if(cancelled.calls.length===2)controller.abort()}}),{name:'AbortError'})
  assert.equal(cancelled.calls.length,2)
})

test('stopping, HTTP 429 and optional nonstop failures do not trigger retries or discard a good page',async () => {
  const m = mock(new Response(null,{status:429,headers:{'retry-after':'70'}}))
  assert.equal((await m.run()).status,'error')
  assert((await m.run()).wegoWaitMs > 60000)
  assert.equal(m.calls.length,1)
  const a = mock(created), c = new AbortController()
  await assert.rejects(a.run(trip,{signal:c.signal,pause:async () => c.abort()}),{name:'AbortError'})
  assert.equal(a.calls.length,1)
  const primary = await mock(created,{...result,metadata:{...result.metadata,hasMore:true}},new Error('private')).run()
  assert.equal(primary.quotes.length,1)
})

test('after a good snapshot, a failed or mismatched poll keeps the earlier fares and reports backoff',async () => {
  const early = {...result,status:'incomplete',pollAgainInSeconds:8}
  for (const failure of [new Error('private'),new Response('malformed'),
    {...result,search:{...result.search,id:'different'}},new Response(null,{status:429})]) {
    const m = mock(created,early,failure)
    const out = await m.run()
    assert.equal(m.calls.length,3)
    assert.equal(out.status,'ok')
    assert.equal(out.quotes[0].total,602.5)
    assert.match(out.note,/Early/)
    if (failure.status === 429) assert(out.wegoWaitMs > 0)
  }
})

test('a settled paged grid reads missing nonstops within three calls and preserves only reported facts',async()=>{
  const full={...result,metadata:{...result.metadata,hasMore:true}}
  const direct={...item,tripId:'nonstop',pricePerPerson:401,
    legs:[{...leg,stopsCount:0,airlineCode:'6E',flightNumber:123,aircraft:'Airbus A320'}],
    baggage:{cabin:'7 kg',checked:'<unsafe>'}}
  const mockScan=mock(created,full,{...result,trips:[direct]})
  const {quotes}=await mockScan.run({...trip,scan:true})
  assert.equal(mockScan.calls.length,3)
  assert.deepEqual(mockScan.calls[2].args.filters,{stops:[0]})
  assert.equal(quotes.length,2)
  assert.equal(quotes[0].baggage,undefined)
  assert.deepEqual(quotes[1].legs[0].flightNumbers,['6E 123'])
  assert.deepEqual(quotes[1].legs[0].aircraft,['Airbus A320'])
  assert.deepEqual(quotes[1].baggage,{cabin:'7 kg'})
})

test('optional public segments use airport-local times and reject mismatched chains', async()=>{
  const d=trip.start,next=year+'-01-21'
  const segment=(from,to,departure,arrival,minutes,number)=>({
    departureAirportCode:from,arrivalAirportCode:to,departureDateTime:departure,arrivalDateTime:arrival,
    airlineCode:'EX',designatorCode:number,durationMinutes:minutes,departureTerminal:'2A'
  })
  const segments=[segment('CCU','HYD',d+'T22:30',next+'T00:30',120,'EX22'),
    segment('HYD','DXB',next+'T08:00',next+'T10:30',240,'EX23')]
  const page={...result,trips:[{...item,legs:[{...leg,segments}]}]}
  const read=async()=>(await mock(created,page).run()).quotes[0].legs[0]
  const details=await read()
  assert.deepEqual(details.flightNumbers,['EX22','EX23'])
  assert.deepEqual(details.layovers,[{airport:'HYD',minutes:450}])
  assert.equal(details.segments[1].departureTerminal,'2A')
  segments[1].departureAirportCode='DEL'
  assert.equal((await read()).layovers,undefined)
  assert.deepEqual((await read()).flightNumbers,[])
})
