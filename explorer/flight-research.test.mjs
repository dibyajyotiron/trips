import assert from 'node:assert/strict'
import test from 'node:test'
import { researchFlights, researchFlightWindow } from './research.mjs'
import { providerLinks } from './provider-links.mjs'

const trip = { tripType:'return', origin:'DXB', destination:'CCU', start:'2090-02-01', end:'2090-02-09', adults:2, currency:'AED', market:'AE' }
const link = {
  title:'Round trip total AED 2,400, taxes included',
  url:'https://www.google.com/travel/flights?gl=ae&from=DXB&to=CCU&fromDate=2090-02-01&toDate=2090-02-09&adults=2&curr=AED'
}
const fare = { ...trip, url:link.url, kind:'flight', total:2400 }
const response = (data, sources) => Response.json({
  object:'response', status:'completed', output:[
    { type:'web_search_call', status:'completed', action:{ sources } },
    { type:'message', role:'assistant', content:[{ type:'output_text', text:JSON.stringify(data) }] }
  ]
})
const run = (quotes, sources, urls = []) => researchFlights({},trip,undefined,()=>response({quotes,sources:urls},sources))

test('flight research is opt-in, shares only the exact route and uses citations for source names and group prices', async () => {
  let sent
  const airline = { url:'https://www.emirates.com/ae/english/flights-from-dubai-to-kolkata/', title:'From AED 20' }
  const result = await researchFlights({}, {
    ...trip, city:'private', country:'private', passport:'private', notes:'private', personalContext:'private',
    usePersonalContext:true, tools:[], instructions:'private', budget:100
  }, undefined, (req,query) => {
    sent = query
    return response({ quotes:[{...fare,provider:'Fake',seller:'Fake',confirmed:true},fare],sources:[airline.url,link.url] },[link,airline])
  })
  const {start,end,...route} = trip
  assert.deepEqual(JSON.parse(sent.input),{mode:'flights',...route,datePairs:[{start,end}]})
  assert.equal(sent.tool_choice,'required')
  assert.deepEqual(sent.tools,[{type:'web_search'}])
  assert.deepEqual(result.sources,[{title:'Google Flights',url:link.url},{title:'Emirates',url:airline.url}])
  assert.equal(result.quotes.length,1)
  assert.equal(result.quotes[0].total,2400)
  assert.equal(result.quotes[0].provider,'Google Flights')
  assert.equal(result.quotes[0].sourceType,'web')
  assert.equal(result.quotes[0].market,'AE')
  assert.equal(result.quotes[0].confirmed,undefined)
  assert.equal(result.quotes[0].seller,undefined)
})

test('flight references exclude bad party, currency, market, route, dates, tax scope, partial or unrelated prices', async () => {
  for (const patch of [{partial:true},{oneWay:true},{subtotal:true},{currency:'INR'},{market:'IN'},{kind:'hotel'},{total:1200},{origin:'AUH'},
    {destination:'BOM'},{adults:1},{start:'2090-02-03'},{end:'2090-02-11'}]) {
    assert.deepEqual((await run([{...fare,...patch}],[link])).quotes,[])
  }
  for (const title of ['Round trip total AED 2400 per adult, taxes included','AED 2400 total before taxes',
    'One-way flight total AED 2400 taxes included','Round trip total AED 3000 taxes included']) {
    assert.deepEqual((await run([fare],[{...link,title}])).quotes,[])
  }
  for (const url of [link.url.replace('gl=ae','gl=in'), link.url.replace('gl=ae&',''),
    link.url.replace('CCU','BOM'), link.url+'&adults=1',link.url+'&currency=INR',link.url+'&fromDate=2090-02-02']) {
    assert.deepEqual((await run([{...fare,url}],[{...link,url}])).quotes,[])
  }
})

test('without an exact price, only cited, public, approved supplier links are returned',async () => {
  const route = 'https://www.airindia.com/in/en/flights-from-dubai-to-kolkata.html'
  const urls = [route, 'https://www.airindia.com.attacker.org/flight','https://www.wego.com/flights/dxb/ccu/',
    'https://www.google.com/url?q=bad', 'https://www.emirates.com/flight?accessToken=secret',
    'https://www.expedia.com/hotels/', 'http://wego.com/', 'https://127.0.0.1/private']
  const result = await run([fare],urls.map(url=>({url,title:'From AED 55'})),[...urls,'https://www.skyscanner.net/flights/'])
  assert.deepEqual(result,{sources:[{title:'Air India',url:route}],quotes:[]})
  await assert.rejects(run([fare],[]),e=>e.status===502)
})

test('flight research shares the plan cancellation, validation and rate-limit guards',async()=>{
  const stop = AbortSignal.abort()
  let calls=0
  const blocked = async()=>{calls++;return new Response('{}',{status:429,headers:{'Retry-After':'35'}})}
  await assert.rejects(researchFlights({},trip,stop,blocked),e=>e.status===504)
  await assert.rejects(researchFlights({},{...trip,market:'XX'},undefined,blocked),e=>e.status===400)
  assert.equal(calls,0)
  await assert.rejects(researchFlights({},trip,undefined,blocked),e=>e.status===429&&e.retryAfter===35)
  assert.equal(calls,1)
})

test('only explicit one-way and two-flight totals qualify for their respective travel modes', async()=>{
  const {end,...one} = {...trip,tripType:'oneway'}
  const both = {...trip,tripType:'multi',secondOrigin:'DEL',secondDestination:'AUH'}
  const single = {title:'One-way total AED 2,400 taxes included',url:link.url.replace('&toDate='+end,'')}
  const combined = {title:'Multi-city total AED 2,400 taxes included',url:link.url+'&secondOrigin=DEL&secondDestination=AUH'}
  const find = async (route,source,patch) => researchFlights({},route,undefined,()=>response({
    quotes:[{...route,url:source.url,total:2400,kind:'flight',...patch}]
  },[source]))
  const outgoing = await find(one,single)
  assert.equal(outgoing.quotes[0].oneWay,true)
  assert.equal(outgoing.quotes[0].end,undefined)
  const multi = await find(both,combined)
  assert.equal(multi.quotes[0].secondOrigin,'DEL')
  assert.equal(multi.quotes[0].secondDestination,'AUH')
  for(const result of [await find(both,combined,{secondOrigin:'BOM'}),await find(one,link),
    await find(both,{...combined,url:link.url}),await find(both,{...combined,title:single.title}),
    await find(one,{...single,title:link.title}),await find(trip,single)]) {
    assert.deepEqual(result.quotes,[])
  }
})

test('a whole date matrix uses one ChatGPT request and accepts prices only for submitted date pairs', async()=>{
  const rows = Array.from({length:7},(_,i)=> Array.from({length:7},(_,j)=>({
    ...trip,start:'2090-02-0'+(i+1),end:'2090-02-'+(j+10)
  }))).flat()
  const offers = rows.map((q,i)=>({ ...fare,...q,total:2100-i,
    url:link.url.replace(trip.start,q.start).replace(trip.end,q.end) }))
  const cites = offers.map(q=>({url:q.url,title:'Round trip total AED '+q.total+' taxes included'}))
  let sent=0
  const request = (req,query)=>{
    sent++
    assert.equal(JSON.parse(query.input).datePairs.length,49)
    return response({quotes:[...offers,fare]},[...cites,link])
  }
  const result = await researchFlightWindow({},rows,undefined,request)
  assert.equal(sent,1)
  assert.equal(result.quotes.length,49)
  assert.equal(result.quotes[0].total,2052)
  assert.equal(result.sources.length,6)
  for(const bad of [[], [...rows,trip],[trip,{...trip,market:'IN'}],[trip,{...trip,origin:'AUH'}],
    [trip,{...trip,tripType:'oneway'}],[{...trip,tripType:'multi',secondOrigin:'SIN'}]]) {
    await assert.rejects(researchFlightWindow({},bad,undefined,request),e=>e.status===400)
  }
  assert.equal(sent,1)
})


test('regional flight search links require independent fare evidence and the correct market', async()=>{
  const sources = providerLinks(trip).filter(l=>l.kind==='flight').map(({url})=>({url,title:link.title}))
  const quotes = sources.map(({url})=>({...fare,url}))
  assert.deepEqual((await run(quotes,sources)).quotes.map(q=>q.provider),['Google Flights','Skyscanner','Wego'])
  const wrong = sources.map(s=>({...s,url:s.url.replace('.ae/','.co.in/').replace('gl=AE','gl=IN')}))
  assert.deepEqual((await run(wrong.map(({url})=>({...fare,url})),wrong)).quotes,[])
})

const outbound = {tripType:'oneway',origin:'CCU',destination:'DXB',start:'2090-01-20',adults:2,currency:'AED',market:'IN'}
const skyPage = 'https://www.skyscanner.co.in/routes/ccu/dxb/kolkata-to-dubai.html'
const guide = 'https://www.wego.co.in/flights/ccu/dxb/cheapest-flights-from-kolkata-to-dubai'
const offer = {...outbound,scope:'adult',currency:'INR',amount:19202,airline:'Sample Air',flightNumber:'ZZ 771',
  departure:'08:00',arrival:'11:25',excerpt:'One way Sample Air ZZ 771 CCU to DXB 20 January 2090 08:00 – 11:25 ₹ 19,202 per passenger',url:skyPage}
const findListings = (listings, sources=[{url:skyPage}]) => researchFlights({},outbound,undefined,(_,query)=>{
  assert.match(query.instructions,/www\.wego\.co\.in/)
  assert.match(query.instructions,/www\.skyscanner\.co\.in/)
  return response({listings,quotes:[]},sources)
})

test('per-passenger listings keep local times and currency without inventing a two-adult total', async()=>{
  const result = await findListings([offer,offer])
  assert.deepEqual(result.quotes,[])
  assert.deepEqual(result.sources,[{title:'Skyscanner',url:skyPage}])
  assert.equal(result.listings.length,1)
  const [listing] = result.listings
  assert.deepEqual(listing,{origin:'CCU',destination:'DXB',tripType:'oneway',start:'2090-01-20',currency:'INR',
    amount:19202,provider:'Skyscanner',url:skyPage,sourceType:'advertised',scope:'adult',evidence:'reported',
    airline:'Sample Air',flightNumber:'ZZ 771',departure:'08:00',arrival:'11:25',checkedAt:listing.checkedAt})
  const source = {url:skyPage,title:'Kolkata to Dubai',snippet:offer.excerpt}
  const [backed] = (await findListings([{...offer,excerpt:undefined,airline:'Fake',flightNumber:'XX 999',arrival:'15:00'}],[source])).listings
  assert.equal(backed.evidence,'provider')
  assert.equal(backed.airline,undefined)
  assert.equal(backed.flightNumber,undefined)
  assert.equal(backed.arrival,undefined)
  assert.equal(backed.departure,undefined)
})

test('the Wego route guide shows each airline separately without inferring a date or schedule', async()=>{
  const base = {...offer,start:undefined,scope:'from',url:guide,excerpt:'Sample Air ₹19,202'}
  const other = {...base,airline:'Example Airlines',amount:21519,excerpt:'Example Airlines ₹21,519'}
  const wrongDate = {...base,start:outbound.start,excerpt:'Sample Air ₹19,202 20 January 2090'}
  const result = await findListings([base,other,wrongDate,{...base,airline:'Fake'}],[{url:guide}])
  assert.deepEqual(result.quotes,[])
  assert.deepEqual(result.listings.map(l=>[l.provider,l.airline,l.amount,l.scope,l.start,l.departure,l.flightNumber]),[
    ['Wego','Sample Air',19202,'from',undefined,undefined,undefined],
    ['Wego','Example Airlines',21519,'from',undefined,undefined,undefined]
  ])
})

test('a ChatGPT-reported group advertisement remains outside verified web prices and rankings',async()=>{
  const url = 'https://www.google.com/travel/flights/flights-from-kolkata-to-dubai.html?gl=IN'
  const group = {...offer,url,scope:'group',currency:'AED',amount:1200,
    excerpt:'One-way January 20, 2090 total for 2 adults AED 1,200'}
  const result = await findListings([group,{...group,adults:1},{...group,excerpt:group.excerpt.replace('2 adults','1 adult')}],[{url}])
  assert.deepEqual(result.quotes,[])
  assert.equal(result.listings.length,1)
  assert.equal(result.listings[0].provider,'Google Flights')
  assert.equal(result.listings[0].scope,'group')
  assert.equal(result.listings[0].adults,2)
  assert.equal(result.listings[0].total,undefined)
})

test('a matching independent result snippet supports a web quote even with a generic title',async()=>{
  const source = {title:'Kolkata to Dubai',url:skyPage,
    snippet:'Sample Air ZZ 771 one way CCU to DXB 20 January 2090 08:00 – 11:25 nonstop, total for 2 adults AED 1,200 taxes included'}
  const item = {...offer,kind:'flight',currency:'AED',total:1200}
  const find = s=>researchFlights({},outbound,undefined,()=>response({quotes:[item]},[s]))
  const {quotes} = await find(source)
  assert.equal(quotes.length,1)
  assert.equal(quotes[0].sourceType,'web')
  assert.deepEqual(quotes[0].legs,[{from:'CCU',to:'DXB',departure:'2090-01-20T08:00',arrival:'2090-01-20T11:25',
    flightNumbers:['ZZ 771'],airlines:['Sample Air'],stops:0}])
  for(const snippet of [undefined,source.snippet.replace('2090','2089'),source.snippet.replace('2 adults','1 adult'),
    source.snippet.replace('total','per person'),source.snippet.replace('taxes included','')]) {
    assert.deepEqual((await find({...source,snippet})).quotes,[])
  }
})

test('reported prices must match the route, date, provider citation, amount, currency, cabin and price basis', async()=>{
  for (const patch of [
    {url:guide},{amount:1},{currency:'AED'},{origin:'BLR'},{destination:'AUH'},{market:'AE'},
    {start:'2090-01-21'},{start:undefined},{tripType:'return'},{scope:'group'},{scope:'other'},
    {excerpt:''},{excerpt:offer.excerpt.replace('2090','2089')},{excerpt:offer.excerpt.replace('20 January','21 January')},
    {excerpt:offer.excerpt.replace('One way','Round trip')},{excerpt:offer.excerpt.replace('passenger','night')},
    {excerpt:offer.excerpt+' Business class'},{excerpt:offer.excerpt+' <script>'}
  ]) {
    assert.equal((await findListings([{...offer,...patch}])).listings,undefined,JSON.stringify(patch))
  }
  for(const url of [skyPage+'?token=secret',skyPage+'?market=AE',skyPage.replace('/dxb/','/auh/'),
    skyPage.replace('.co.in','.ae'),skyPage.replace('.co.in','.co.in.example.org'),'https://www.skyscanner.co.in/']) {
    assert.equal((await findListings([{...offer,url}],[{url}])).listings,undefined,url)
  }
})

test('only a route-confirmed, undated search headline can supply a starting price from a source-only reply', async()=>{
  const sources = [
    {url:guide,title:'Cheap Flights From Kolkata To Dubai From ₹31,000 | CCU - DXB'},
    {url:skyPage,title:'Flights from CCU to DXB from ₹22,000 Return | Skyscanner'},
    {url:'https://www.google.com/travel/flights',title:'Find cheap flights from ₹199'},
    {url:skyPage+'?v=2',title:'Fly CCU to DXB 12 December 2089 from ₹20,000'}
  ]
  const result = await researchFlights({},outbound,undefined,()=>response({quotes:[],sources:sources.map(s=>s.url)},sources))
  assert.deepEqual(result.quotes,[])
  assert.equal(result.listings.length,1)
  const [lead] = result.listings
  assert.deepEqual([lead.provider,lead.scope,lead.amount,lead.currency,lead.start,lead.adults,lead.evidence],
    ['Wego','from',31000,'INR',undefined,undefined,'provider'])
})

test('a cited route page cannot rescue a contradictory route or conflicting price row',async()=>{
  for (const excerpt of [offer.excerpt.replace('CCU','BOM'),offer.excerpt.replace('DXB','AUH'),offer.excerpt+' AED 100, ₹ 29,000']) {
    assert.equal((await findListings([{...offer,excerpt}])).listings,undefined)
  }
  const result = await findListings([offer],[{url:skyPage,snippet:offer.excerpt.replace('19,202','25,202')}])
  assert.equal(result.listings,undefined)
})

test('a changed Google share-link parameter cannot masquerade as a price on the requested dates or for this party',async()=>{
  const google = route => providerLinks(route).find(v=>v.id==='google').url
  const url = google(trip)
  for(const candidate of [url+'&tfs=duplicate',google({...trip,start:'2090-02-02'}),google({...trip,adults:1}),
    google({...trip,origin:'AUH'}),url+'&q=unrelated']) {
    assert.deepEqual((await run([{...fare,url:candidate}],[{title:link.title,url:candidate}])).quotes,[])
  }
})
