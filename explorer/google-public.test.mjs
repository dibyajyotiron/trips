import { test } from 'node:test'
import assert from 'node:assert/strict'
import { googleFlightSearchUrl, googlePublicFares } from './google-public.mjs'

const trip = {origin:'CCU',destination:'DXB',tripType:'oneway',start:'2038-01-20',adults:2,currency:'AED',market:'IN'}
const back = {...trip,tripType:'return',end:'2038-01-27'}
const oneWayUrl = 'https://www.google.com/travel/flights?tfs=GhoSCjIwMzgtMDEtMjBqBRIDQ0NVcgUSA0RYQkABQAFIAZgBAg&gl=IN&hl=en&curr=AED'

test('Google search links pin each direction, date, cabin, number of adults, currency and market', () => {
  assert.equal(googleFlightSearchUrl({...trip,passport:'private',notes:'private',end:back.end}),oneWayUrl)
  assert.equal(new URL(googleFlightSearchUrl(back)).searchParams.get('tfs'),
    'GhoSCjIwMzgtMDEtMjBqBRIDQ0NVcgUSA0RYQhoaEgoyMDM4LTAxLTI3agUSA0RYQnIFEgNDQ1VAAUABSAGYAQE')
  const split = new URL(googleFlightSearchUrl({...back,returnAirport:'AUH',adults:1,market:'AE'}))
  assert.equal(split.searchParams.get('gl'),'AE')
  const decoded = Buffer.from(split.searchParams.get('tfs'),'base64url').toString('latin1')
  assert.match(decoded,/2038-01-20.*CCU.*DXB.*2038-01-27.*AUH.*CCU\x40\x01\x48\x01\x98\x01\x03$/s)
  assert.equal(googleFlightSearchUrl({...back,tripType:'multi',secondOrigin:'AUH',secondDestination:'CCU',adults:1,market:'AE'}),split.href)
  for (const invalid of [{adults:0},{adults:10},{start:'2038-02-29'},{destination:'CCU'},{currency:'?curr='},
    {tripType:'unknown'},{tripType:'multi'},{origin:'https://example.org'}])
    assert.equal(googleFlightSearchUrl({...back,...invalid}),undefined)
})

// Compact synthetic page, with no Google account, page script or booking information.
function leg(a,b,number) {
  const part = []
  part[3] = a
  part[6] = b
  part[22] = ['ZZ',number]
  return part
}
function flight(total=1200) {
  const info = ['ZZ',['Example Air'],[leg('CCU','BOM','100'),leg('BOM','DXB','200')],
    'CCU',[2038,1,20],[16],'DXB',[2038,1,21],[null,15],585]
  return [info,[[null,total],'secret-token'],null,null,[null,null,null,null,1,null,[null,2]]]
}
function page(top=[flight()], other=[], round=false, {origins=['CCU'],destinations=['DXB'],header}={}) {
  const chosen = (type,text) => '<span aria-label="Change ' + type + '."></span><span><span>' + text + '</span></span>'
  const side = codes => [codes.map(code=>[code,0])]
  const routes = [[side(origins),side(destinations)]]
  if (round) routes.push([side(destinations),side(origins)])
  return chosen('ticket type',round ? 'Round trip' : 'One way') + chosen('seating class','Economy') +
    '<span>Location</span>&#8203;<span>India</span><span aria-label="Currency AED"></span>' +
    '<span aria-label="2 passengers, change number of passengers."></span>' +
    '<span aria-valuenow="2" aria-label="Number of adult passengers"></span>' +
    '<input value="Wed, Jan 20" placeholder="Departure">' +
    (round ? '<input value="Wed, Jan 27" placeholder="Return">' : '') +
    "<script>AF_initDataCallback({key: 'ds:1', hash: '1', data:" +
    JSON.stringify([null,header??routes,[top],[other]]) + ', sideChannel:{}})</script>'
}
const response = body => new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8'}})
const read = (body,search=trip) => googlePublicFares(search,{fetchImpl:async()=>response(body)})

test('one public page provides each distinct complete priced flight and no reusable tokens', async() => {
  const direct = flight(1500)
  direct[0][2] = [leg('CCU','DXB','301')]
  direct[0][5] = [20,35]
  direct[0][9] = 310
  let calls = 0
  const result = await googlePublicFares(trip,{fetchImpl:async(url,init) => {
    calls++
    assert.equal(url,oneWayUrl)
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    assert.equal(init.cache,'no-store')
    assert.deepEqual(init.headers,{accept:'text/html'})
    return response(page([direct],[flight(),flight(),flight(null)]))
  }})
  assert.equal(calls,1)
  assert.equal(result.status,'ok')
  assert.deepEqual(result.quotes.map(q=>q.total),[1200,1500])
  const [q,nonstop] = result.quotes
  assert.equal(q.sourceType,'public')
  assert.equal(q.provider,'Google')
  assert.equal(q.oneWay,true)
  assert.equal(q.partial,false)
  assert.equal(q.seller,undefined)
  assert.equal(q.url,oneWayUrl)
  assert.equal(q.linkType,'search')
  assert.doesNotMatch(JSON.stringify(result),/secret-token|sideChannel|script/)
  assert.deepEqual(q.legs,[{from:'CCU',to:'DXB',departure:'2038-01-20T16:00',arrival:'2038-01-21T00:15',
    airlines:['Example Air'],minutes:585,stops:1,flightNumbers:['ZZ 100','ZZ 200'],via:['BOM'],carrierCode:'ZZ'}])
  assert.equal(nonstop.legs[0].stops,0)
})

test('round-trip public page is always a preview until there is a selected return', async() => {
  const html = page([flight()],[],true)
  const {quotes:[q]} = await read(html,back)
  assert.equal(q.partial,true)
  assert.equal(q.oneWay,false)
  assert.equal(q.end,back.end)
  assert.equal(q.legs.length,1)
  assert.deepEqual((await read(html,trip)).quotes,[])
  assert.deepEqual((await read(html,{...back,end:'2038-01-28'})).quotes,[])
})

test('reject incorrect market, dates, passenger count, currency, cabin or route and unusable HTML', async() => {
  for (const [a,b] of [['India','United States'],['Jan 20','Jan 19'],['2 passengers','3 passengers'],
    ['now="2"','now="1"'],['Currency AED','Currency INR'],['Economy','First'],['One way','Round trip'],
    ['"CCU"','"MAA"'],["'ds:1'","'ds:4'"],['data:[','data:[garbage']]) {
    assert.deepEqual((await read(page().replace(a,b))).quotes,[],a)
  }
  assert.deepEqual((await read('<html>Consent required</html>')).quotes,[])
})

test('omit malformed offers and unsafe labels without discarding usable neighbours',async() => {
  for (const mutate of [r=>r[0][4][0]++,r=>r[0][7][1]=13,r=>r[0][5]=[25],
    r=>r[0][2][1][3]='AUH',r=>r[0][2][0][22][1]='<script>',r=>r[0][1]=['https://unsafe'],
    r=>r[0][6]='AUH',r=>r[0][9]=0,r=>r[1][0][1]=-1,r=>r[4][6][1]=1]) {
    const bad = flight(900)
    mutate(bad)
    assert.deepEqual((await read(page([bad],[flight()]))).quotes.map(q=>q.total),[1200])
  }
})

test('skip scans and multi-city requests, never retry failed checks or reveal transport errors', async() => {
  let calls=0
  const fetchImpl = async()=>{calls++; throw new Error('private transport information')}
  for (const search of [{...trip,scan:true},{...back,tripType:'multi',secondOrigin:'AUH',secondDestination:'CCU'}])
    assert.equal((await googlePublicFares(search,{fetchImpl})).status,'unavailable')
  assert.equal(calls,0)
  const failure = await googlePublicFares(trip,{fetchImpl})
  assert.equal(calls,1)
  assert.equal(failure.status,'error')
  assert.doesNotMatch(JSON.stringify(failure),/private/)
  for(const invalid of [new Response(page(),{status:429}),new Response(page()),response(' '.repeat(6_000_001)+page())]) {
    const result = await googlePublicFares(trip,{fetchImpl:async()=>invalid})
    assert.deepEqual(result.quotes,[])
  }
})

test('public Google returns local timestamps, aircraft and exact overnight layovers on complete segments', async()=>{
  const row=flight()
  const [out,next]=row[0][2]
  Object.assign(out,{8:[16],10:[18,30],11:150,17:'Airbus A320',20:[2038,1,20],21:[2038,1,20]})
  Object.assign(next,{8:[22,15],10:[null,15],11:210,17:'Boeing 777',20:[2038,1,20],21:[2038,1,21]})
  const leg=(await read(page([row]))).quotes[0].legs[0]
  assert.deepEqual(leg.aircraft,['Airbus A320','Boeing 777'])
  assert.deepEqual(leg.layovers,[{airport:'BOM',minutes:225}])
  assert.equal(leg.segments[1].arrival,'2038-01-21T00:15')
  assert.equal(leg.segments[1].flightNumber,'ZZ 200')
  assert.equal(leg.segments[1].carrierCode,'ZZ')
  next[17]='<unknown>'
  row[0][13]=[[225,'BOM','BOM']]
  assert.deepEqual((await read(page([row]))).quotes[0].legs[0].aircraft,['Airbus A320'])
  next[21]=null
  assert.equal((await read(page([row]))).quotes[0].legs[0].segments,undefined)
})

const choices = {origins:['CCU','RDP'],destinations:['DXB','AUH','SHJ']}
const grouped = {...trip,nearOrigin:true,nearDestination:true}
function nearbyFlight(from,to,total) {
  const row=flight(total)
  row[0][3]=row[0][2][0][3]=from
  row[0][6]=row[0][2][1][6]=to
  return row
}
function decode(url) {
  return Buffer.from(new URL(url).searchParams.get('tfs'),'base64url').toString('latin1')
}

function detailedSide(codes) {
  const cities={CCU:'Kolkata',RDP:'Durgapur',DXB:'Dubai',AUH:'Abu Dhabi',SHJ:'Sharjah'}
  return codes.map(code=>[[code,0],cities[code]+' Airport',['city',cities[code]]])
}

test('detailed Google airport headers yield the same exact and nearby prices as compact headers',async()=>{
  const rows=[flight(),nearbyFlight('CCU','AUH',810),nearbyFlight('RDP','AUH',720),nearbyFlight('CCU','SHJ',550)]
  for(const [query,origins,destinations,expected] of [
    [trip,['CCU'],['DXB'],[1200]],
    [{...trip,nearDestination:true},['CCU'],['DXB','AUH'],[810,1200]],
    [grouped,['CCU','RDP'],['DXB','AUH'],[720,810,1200]]
  ]){
    const run=async options=>{
      const html=page(rows,[],false,options)
      const {quotes}=await googlePublicFares(query,{...choices,fetchImpl:async()=>response(html)})
      return quotes.map(v=>[v.total,v.legs[0].from,v.legs[0].to])
    }
    const detailed=await run({header:[[detailedSide(origins),detailedSide(destinations)]]})
    assert.deepEqual(detailed.map(v=>v[0]),expected)
    assert.deepEqual(detailed,await run({origins,destinations}))
  }
})

test('Google validates all entries on both sides of each detailed route header',async()=>{
  const query={...back,nearOrigin:true,nearDestination:true}
  const run=header=>googlePublicFares(query,{...choices,
    fetchImpl:async()=>response(page([flight()],[],true,{header}))})
  const routes=()=>[
    [detailedSide(['CCU']),detailedSide(['DXB'])],
    [detailedSide(['DXB']),detailedSide(['CCU'])]
  ]
  assert.equal((await run(routes())).quotes.length,1)
  for(const direction of [0,1])for(const end of [0,1]){
    const valid=routes()[direction][end][0]
    for(const bad of [[['MEL',0],'Other',['city','Other']],valid,null,[],{},['AUH',0],[[null,0]]]){
      const header=routes()
      header[direction][end].push(bad)
      assert.deepEqual((await run(header)).quotes,[],JSON.stringify(header))
    }
  }
})
test('Google includes repeated airport fields on the enabled side of one search, reversed on a return', () => {
  assert.equal(googleFlightSearchUrl(trip,choices),oneWayUrl)
  // Never trust arrays supplied in a client request.
  assert.equal(googleFlightSearchUrl({...grouped,...choices}),oneWayUrl)
  const dep=code=>'\x6a\x05\x12\x03'+code
  const arr=code=>'\x72\x05\x12\x03'+code
  const prefix='\x1a\x2f\x12\x0a'
  const out=prefix+trip.start+dep('CCU')+dep('RDP')+arr('DXB')+arr('AUH')+arr('SHJ')
  const inbound=prefix+back.end+dep('DXB')+dep('AUH')+dep('SHJ')+arr('CCU')+arr('RDP')
  assert.equal(decode(googleFlightSearchUrl(grouped,choices)),out+'\x40\x01\x40\x01\x48\x01\x98\x01\x02')
  assert.equal(decode(googleFlightSearchUrl({...grouped,...back},choices)),out+inbound+'\x40\x01\x40\x01\x48\x01\x98\x01\x01')
  assert.doesNotMatch(decode(googleFlightSearchUrl({...trip,nearOrigin:true},choices)),/AUH|SHJ/)
  assert.doesNotMatch(decode(googleFlightSearchUrl({...trip,nearDestination:true},choices)),/RDP/)
  const nine = googleFlightSearchUrl({...grouped,...back,adults:9},{
    origins:['CCU','RDP','IXR','JSR','IXB'],destinations:['DXB','AUH','SHJ','DWC','RKT']
  })
  assert.equal(new URL(nine).searchParams.get('tfs').length,255)
})

test('nearby Google prices carry the operating airports and require resolved locations on each side', async()=>{
  const html=page([flight(),nearbyFlight('RDP','AUH',820),nearbyFlight('CCU','SHJ',900),
    nearbyFlight('MAA','DXB',200),nearbyFlight('CCU','BAH',350)],[],false,choices)
  let calls=0
  const data=await googlePublicFares(grouped,{...choices,fetchImpl:async url=>{
    calls++
    assert.equal(url,googleFlightSearchUrl(grouped,choices))
    return response(html)
  }})
  assert.equal(calls,1)
  assert.equal(data.searchUrl,googleFlightSearchUrl(grouped,choices))
  assert.deepEqual(data.quotes.map(v=>v.total),[820,900,1200])
  const best=data.quotes[0]
  assert.equal(best.origin,'CCU')
  assert.equal(best.destination,'DXB')
  assert.equal(best.nearOrigin,true)
  assert.equal(best.nearDestination,true)
  assert.equal(best.legs[0].from,'RDP')
  assert.equal(best.legs[0].to,'AUH')
  assert.match(best.title,/RDP.*AUH/)
  assert.deepEqual((await read(html)).quotes,[])
  const onlyArrival={...choices,origins:['CCU']}
  const listed=page([nearbyFlight('CCU','AUH',910),nearbyFlight('RDP','AUH',100)],[],true,onlyArrival)
  const result=await googlePublicFares({...back,nearDestination:true},{...choices,fetchImpl:async()=>response(listed)})
  assert.equal(result.quotes.length,1)
  assert.equal(result.quotes[0].partial,true)
  assert.equal(result.quotes[0].nearOrigin,undefined)
  assert.equal(result.quotes[0].legs[0].to,'AUH')
  for (const bad of [html.replace('"SHJ"','"AMS"'),html.replace('Currency AED','Currency USD'),html.replace('Jan 20','Jan 19')]) {
    assert.deepEqual((await googlePublicFares(grouped,{...choices,fetchImpl:async()=>response(bad)})).quotes,[])
  }
})

test('reject invalid or oversized airport groups without sending the request',async()=>{
  let count=0
  for (const destinations of [[],['AUH'],['DXB','?q=untrusted'],['DXB','AUH','SHJ','DWC','RKT','FJR']]) {
    const result=await googlePublicFares(grouped,{destinations,fetchImpl:async()=>{count++}})
    assert.equal(result.status,'unavailable')
  }
  assert.equal(count,0)
})

test('nonstop Google share links constrain each leg and retain the resolved airports',()=>{
  const one=decode(googleFlightSearchUrl(trip,{nonstop:true}))
  assert.equal(one,'\x1a\x1c\x12\x0a'+trip.start+'\x28\x01'+decode(oneWayUrl).slice(14))
  const both=decode(googleFlightSearchUrl({...back,...grouped,tripType:'return'},{...choices,nonstop:true}))
  assert.match(both,/^\x1a\x31\x12\x0a2038-01-20\x28\x01.*CCU.*RDP.*DXB.*AUH.*SHJ\x1a\x31\x12\x0a2038-01-27\x28\x01.*DXB.*AUH.*SHJ.*CCU.*RDP/s)
  assert.equal(googleFlightSearchUrl({...trip,nonstop:true}),oneWayUrl)
  assert.equal(googleFlightSearchUrl(trip,{nonstop:false}),oneWayUrl)
})

test('Google retains nonstop 3L 167 to AUH when the response covers a subset of Dubai airports',async()=>{
  const direct=nearbyFlight('CCU','AUH',1000)
  const part=leg('CCU','AUH','167')
  part[22]=['3L',167]
  direct[0][0]='3L'
  direct[0][1]=['Example Air']
  direct[0][2]=[part]
  direct[0][7]=[2038,1,20]
  direct[0][8]=[19,25]
  direct[0][9]=295
  const query={...trip,nearDestination:true}
  const options={destinations:['DXB','SHJ','AUH','FJR'],nonstop:true}
  const run=(destinations,detailed=false)=>googlePublicFares(query,{...options,fetchImpl:async()=>response(
    page([flight(500)],[direct,nearbyFlight('CCU','SHJ',200)],false,
      detailed?{header:[[detailedSide(['CCU']),detailedSide(destinations)]]}:{destinations}))})
  const result=await run(['AUH','DXB','SHJ'])
  assert.equal(result.searchUrl,googleFlightSearchUrl(query,options))
  assert.equal(result.quotes.length,1)
  const [q]=result.quotes
  assert.equal(q.destination,'DXB')
  assert.equal(q.legs[0].to,'AUH')
  assert.equal(q.legs[0].stops,0)
  assert.deepEqual(q.legs[0].flightNumbers,['3L 167'])
  assert.deepEqual((await run(['DXB','AUH'],true)).quotes.map(v=>v.legs[0].flightNumbers),[['3L 167']])
  assert.equal(q.total,1000)
  assert.equal((await run(['AUH'])).quotes.length,1)
  for(const destinations of [[],['DXB'],['AUH','AUH'],['AUH','ABC']])
    assert.deepEqual((await run(destinations)).quotes,[])
})
