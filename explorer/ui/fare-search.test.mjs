import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {shift,today} from './planner.mjs'
import {cellKey,createFlightScans,fareChannels,flightDraft,flightPlan,offersFor,scanSummary,validOffer} from './fare-search.mjs'

const start=shift(today(),35),end=shift(start,14)
const draft={origin:'CCU',destination:'CDG',adults:3,currency:'USD',start,end,tripType:'return'}
const flexible={...draft,startMode:'around',startFlex:1}
const multi={...draft,tripType:'multi',secondOrigin:'NCE',secondDestination:'DXB'}
const one={...draft,tripType:'oneway'}
const source={title:'Sample airline',url:'https://example.org/fares'}

function fare(t,total,minutes=450,stops=1){
 const legs=[{from:t.origin,to:t.destination,departure:t.start+'T08:30',minutes,stops}]
 if(t.end)legs.push({from:t.secondOrigin||t.destination,to:t.secondDestination||t.origin,departure:t.end+'T14:00',minutes,stops})
 return {...t,kind:'flight',sourceType:'supplier',oneWay:t.tripType==='oneway',total,legs}
}
const web=(t,total)=>({...fare(t,total),sourceType:'web',legs:undefined,url:source.url})

// Ignore abort deliberately. Release each request by hand to exercise late
// and out-of-order delivery without relying on timers or network access.
function deferred(){
 const calls=[]
 const scans=createFlightScans((path,body,signal)=>new Promise((resolve,reject)=>calls.push({path,body,signal,resolve,reject})))
 return {calls,scans,row:plan=>scans.snapshot().find(r=>r.key===plan.key)}
}

test('flight plans isolate route fields, derive markets and keep distinct itineraries separate',()=>{
 const profile={...draft,passport:'India',residence:'Spain',personalContext:'Private',notes:'Private',rooms:2}
 const d=flightDraft(profile,{id:'CDG',start,end,route:{returnAirport:'NCE'}})
 const plan=flightPlan({...profile,...d})
 assert.deepEqual(plan.cells,[{...draft,tripType:'multi',secondOrigin:'NCE',secondDestination:'CCU',
  city:'Paris',country:'France',market:'IN'}])
 const dubai=flightPlan({...draft,origin:'DXB'})
 const pinned=flightPlan({...draft,origin:'DXB',marketOverride:'IN'})
 assert.equal(dubai.cells[0].market,'AE')
 assert.equal(pinned.cells[0].market,'IN')
 assert.notEqual(dubai.key,pinned.key)
 assert.notEqual(plan.key,flightPlan(multi).key)
 const outbound=flightPlan({...multi,tripType:'oneway'}).cells[0]
 assert.deepEqual(outbound,{origin:'CCU',destination:'CDG',city:'Paris',country:'France',adults:3,currency:'USD',market:'IN',tripType:'oneway',start})
 assert.equal(cellKey(outbound),start+'|')
 for(const invalid of [{...draft,destination:'CCU'},{...multi,secondOrigin:''},{...multi,secondDestination:'NCE'}]){
  assert.ok(flightPlan(invalid).error)
  assert.deepEqual(flightPlan(invalid).cells,[])
 }
})

for(const request of [draft,one,multi])test(request.tripType+' ranks complete group fares separately from provisional and web prices',()=>{
 const plan=flightPlan(request),[t]=plan.cells
 const cheap=fare(t,1200),fast=fare(t,1350,380),direct=fare(t,1500,440,0)
 const preview={...fare(t,300),partial:true,legs:cheap.legs.slice(0,1)}
 const reference=web(t,500)
 const rejected=[
  {market:'AE'},{adults:1},{currency:'INR'},{start:end},{subtotal:true},{total:0},{total:Infinity},
  {expiresAt:'2020-01-01'},{legs:[{...cheap.legs[0],departure:123},...cheap.legs.slice(1)]},{oneWay:!cheap.oneWay},{legs:[]},{tripType:'other'},
  {legs:cheap.legs.map(l=>({...l,departure:shift(t.start,1)+'T08:30'}))},
  ...(t.end?[{legs:cheap.legs.slice(0,1)}]:[{end},{roundTrip:true},{legs:[...cheap.legs,...cheap.legs]}]),
  ...(t.tripType==='multi'?[{secondOrigin:'CDG'},{secondDestination:'CCU'},
   {legs:[cheap.legs[0],{...cheap.legs[1],from:'CDG'}]}]:[])
 ].map(patch=>({...fare(t,100),...patch}))
 for(const offer of rejected)assert.equal(validOffer(offer,t),false,JSON.stringify(offer))
 const cell={live:{quotes:[...rejected,preview,direct,fast,cheap]},web:{quotes:[reference,{...reference,partial:true}]}}
 assert.deepEqual(offersFor(cell,t),{fares:[cheap,fast,direct],previews:[preview],references:[reference]})
 assert.equal(offersFor(cell,t,'minutes').fares[0],fast)
 assert.equal(offersFor(cell,t,'stops').fares[0],direct)
 const summary=scanSummary(plan,{items:{[cellKey(t)]:cell}})
 assert.equal(summary.best.offer,cheap)
 assert.equal(summary.priced,1)
 assert.equal(scanSummary(plan,{items:{[cellKey(t)]:{live:{quotes:[preview]}}}}).best,null)
})

test('live workers share a bounded queue, skip duplicates and retain results when refreshing a single pair',async()=>{
 const {scans,calls,row}=deferred()
 const plan=flightPlan(flexible),other=flightPlan(one)
 scans.start(flexible,plan,'live')
 scans.start(flexible,plan,'live')
 scans.start(one,other,'live')
 const workers=calls.length
 assert.ok(workers===1||workers===2)
 assert.equal(row(plan).checking.length,workers)
 assert.equal(row(other).busy,true)
 assert.deepEqual(row(other).checking,[])
 // Resolve the second request first whenever two workers are available.
 const order=workers===2?[1,0,2,3]:[0,1,2,3]
 for(const [completed,index] of order.entries()){
  assert.ok(calls.length-completed<=workers)
  const call=calls[index]
  assert.equal(call.path,'/api/flights')
  const trip=index<3?plan.cells[index]:other.cells[0]
  assert.deepEqual(call.body,index<3?{...trip,scan:true}:trip)
  call.resolve({quotes:[fare(trip,1500-index*100)]})
  await flush()
 }
 assert.equal(calls.length,4)
 assert.equal(row(other).busy,false)
 assert.equal(row(plan).completed,3)
 assert.deepEqual(row(plan).checking,[])
 assert.equal(scanSummary(plan,row(plan)).best.t,plan.cells[2])
 const trip=plan.cells[0]
 scans.start(flexible,plan,'live',cellKey(trip))
 assert.deepEqual(calls[4].body,trip)
 calls[4].resolve({quotes:[fare(trip,900)]})
 await flush()
 const summary=scanSummary(plan,row(plan))
 assert.equal(summary.priced,3)
 assert.equal(summary.best.offer.total,900)
})

test('web requests batch 49 date pairs, send a flat remainder, and never replace a live total with a cheaper reference',async()=>{
 const {scans,calls,row}=deferred()
 const window={...draft,startMode:'around',startFlex:2,endMode:'between',endUntil:shift(end,9)}
 const plan=flightPlan(window),first=plan.cells[0],last=plan.cells.at(-1)
 assert.equal(plan.cells.length,50)
 scans.start(window,plan,'web')
 assert.deepEqual(calls[0].body,{trips:plan.cells.slice(0,49)})
 calls[0].resolve({quotes:[web(first,500),web(last,10),{...web(first,20),market:'AE'}],sources:[source]})
 await flush()
 assert.deepEqual(calls[1].body,last)
 assert.ok(calls.every(c=>c.path==='/api/flights/research'))
 calls[1].resolve({quotes:[web(last,400)],sources:[source]})
 await flush()
 assert.deepEqual(row(plan).sources,[source])
 const summary=scanSummary(plan,row(plan))
 assert.equal(summary.done,50)
 assert.equal(summary.priced,0)
 assert.equal(summary.prices.get(cellKey(first)).total,500)
 assert.equal(summary.best.offer.total,400)
 scans.start(window,plan,'live',cellKey(first))
 calls[2].resolve({quotes:[fare(first,1100)]})
 await flush()
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,1100)
 assert.equal(offersFor(row(plan).items[cellKey(first)],first).references.length,1)
})

test('cancelling or clearing drops queued work and ignores late completions after restarting identical dates',async()=>{
 const {scans,calls,row}=deferred(),plan=flightPlan(flexible)
 scans.start(flexible,plan,'live')
 const first=calls.slice()
 scans.cancel(row(plan).id)
 assert.ok(first.every(c=>c.signal.aborted))
 assert.equal(row(plan).stopped,true)
 assert.deepEqual(row(plan).checking,[])
 scans.start(flexible,plan,'live',cellKey(plan.cells[2]))
 for(const call of first)call.resolve({quotes:[fare(call.body,100)]})
 await flush()
 assert.equal(calls.length,first.length+1)
 assert.equal(scanSummary(plan,row(plan)).done,0)
 assert.deepEqual(row(plan).checking,[cellKey(plan.cells[2])])
 const second=calls.at(-1)
 scans.clear()
 assert.ok(second.signal.aborted)
 assert.deepEqual(scans.snapshot(),[])
 scans.start(flexible,plan,'live',cellKey(plan.cells[2]))
 second.resolve({quotes:[fare(second.body,200)]})
 await flush()
 assert.equal(row(plan).completed,0)
 assert.equal(scanSummary(plan,row(plan)).best,null)
 calls.at(-1).resolve({quotes:[fare(plan.cells[2],1300)]})
 await flush()
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,1300)
})

test('a rate limit stops the affected scan and leaves unrelated queued searches intact',async()=>{
 const {scans,calls,row}=deferred(),plan=flightPlan(flexible),other=flightPlan(one)
 scans.start(flexible,plan,'live')
 scans.start(one,other,'live')
 const first=calls.slice()
 first[0].reject(Object.assign(new Error('Try again later'),{status:429}))
 await flush()
 assert.equal(row(plan).stopped,true)
 assert.equal(row(plan).error,'Try again later')
 assert.ok(first.every(call=>call.signal.aborted))
 for(const call of first.slice(1))call.resolve({quotes:[]})
 await flush()
 assert.equal(calls.length,first.length+1)
 assert.deepEqual(calls.at(-1).body,other.cells[0])
 calls.at(-1).resolve({quotes:[fare(other.cells[0],700)]})
 await flush()
 assert.equal(scanSummary(other,row(other)).best.offer.total,700)
})

test('only one metered Wego search starts until supplier capacity is known',async()=>{
 const {scans,calls,row}=deferred(),plan=flightPlan(flexible)
 scans.start(flexible,plan,'live',null,true)
 assert.equal(calls.length,1)
 calls[0].resolve({quotes:[],wegoWaitMs:19000})
 await flush()
 assert.ok(row(plan).waitUntil>Date.now()+15000)
 assert.equal(calls.length,1)
 scans.cancel(row(plan).id)
 assert.equal(row(plan).busy,false)
})

test('public checks publish independently and extend Wego without losing another provider',async()=>{
 const {scans,calls,row}=deferred()
 const plan=flightPlan(one),[t]=plan.cells,key=cellKey(t)
 const quote=(provider,total,seller)=>({...fare(t,total),provider,seller,sourceType:'public'})
 const current=()=>row(plan).items[key]
 const totals=()=>offersFor(current(),t).fares.map(v=>v.total)
 scans.start(one,plan,'live',null,false,fareChannels([],'oneway'))
 assert.deepEqual(calls.map(c=>c.body.provider),['wego','google'])
 assert.ok(calls.every(c=>c.path==='/api/flights/public'))
 const google=quote('Google',1200)
 calls[1].resolve({quotes:[google,{...google,market:'AE'},{...google,adults:5}],sources:[{id:'google',status:'ok'}]})
 await flush()
 assert.deepEqual(totals(),[1200])
 assert.equal(row(plan).busy,true)
 const wego=quote('Wego',900,'Wego')
 calls[0].resolve({quotes:[wego],cursor:'next',sellers:[{name:'Wego',cursor:'skip'},{name:'Air',cursor:'agency'}],sources:[{id:'wego',status:'ok'}]})
 await flush()
 assert.equal(calls[2].body.cursor,'agency')
 calls[2].resolve({quotes:[quote('Wego',1000,'Air'),quote('Wego',90,'other')]})
 await flush()
 assert.equal(row(plan).busy,false)
 assert.deepEqual(totals(),[900,1000,1200])
 assert.equal(current().live.cursor,'next')
 scans.start(one,plan,'live',key,false,{sites:['wego'],partners:[],cursor:'next'})
 assert.equal(calls.length,4)
 assert.equal(calls[3].body.cursor,'next')
 calls[3].resolve({quotes:[wego,quote('Wego',810,'New')],sources:[{id:'wego',status:'ok'}]})
 await flush()
 assert.deepEqual(totals(),[810,900,1000,1200])
 assert.equal(current().live.sources.length,2)
 assert.equal(current().live.sellers.length,2)
 assert.equal(current().live.cursor,undefined)
 scans.start(one,plan,'live',key,false,{sites:['wego'],partners:[],batch:true})
 assert.equal(calls[4].body.cursor,'skip')
 scans.cancel(row(plan).id)
 calls[4].resolve({quotes:[quote('Wego',5,'Wego')]})
 await flush()
 assert.deepEqual(totals(),[810,900,1000,1200])
 scans.clear()
 assert.equal(row(plan),undefined)
})

test('public prices never duplicate a connected provider and bulk scans skip the public Google page',()=>{
 const suppliers=['google','skyscanner','wego'].map(id=>({id,configured:true}))
 assert.deepEqual(fareChannels([],'return',true),{sites:['wego'],partners:[]})
 assert.deepEqual(fareChannels([],'multi'),{sites:[],partners:[]})
 assert.deepEqual(fareChannels(suppliers,'return'),{sites:[],partners:['google','skyscanner','wego']})
 assert.deepEqual(fareChannels(suppliers,'multi'),{sites:[],partners:['google','skyscanner']})
 assert.deepEqual(fareChannels(suppliers.slice(1),'oneway'),{sites:['google'],partners:['skyscanner','wego']})
})
test('public guide prices stay separate across mismatched dates, groups and itinerary types',async()=>{
 const {advertisementsFor}=await import('./fare-search.mjs')
 const plan=flightPlan(one),[t]=plan.cells
 const ad={...t,sourceType:'advertised',scope:'adult',amount:120}
 const generic={...ad,scope:'from',start:undefined}
 const invalid=[{scope:'group',adults:1},{start:shift(t.start,1)},{tripType:'return'},{origin:'DXB'},{amount:-1},{currency:'X'}]
 const ads=[generic,ad,...invalid.map(v=>({...ad,...v}))]
 assert.deepEqual(advertisementsFor(ads,t),[generic,ad])
 assert.equal(scanSummary(plan,{items:{[cellKey(t)]:{web:{quotes:ads}}}}).best,null)
})

test('nearby requests stay provider-defined and preserve the exact primary airports and date count',async()=>{
 const d={...flexible,origin:'DXB',destination:'LHR'}
 const expected=flightPlan(d)
 const near=flightPlan({...d,nearDestination:true,nearOrigin:true})
 assert.deepEqual(near.cells,expected.cells.map(t=>({...t,nearDestination:true,nearOrigin:true})))
 assert.ok(near.cells.every(t=>t.market==='AE'))
 assert.deepEqual(near.outbound,expected.outbound)
 assert.deepEqual(near.inbound,expected.inbound)
 assert.equal(flightPlan({...d,nearDestination:false,nearOrigin:false}).key,expected.key)
 assert.equal(flightPlan({...d,nearDestination:'true',nearOrigin:1}).key,expected.key)
 assert.equal(flightPlan({...multi,nearDestination:true,nearOrigin:true}).key,flightPlan(multi).key)
 assert.equal(new Set([expected.key,near.key,flightPlan({...d,nearOrigin:true}).key,
  flightPlan({...d,nearDestination:true}).key]).size,4)
 const {scans,calls}=deferred()
 scans.start(d,near,'web')
 assert.deepEqual(calls[0].body.trips,expected.cells)
 scans.clear()
})

test('each actual airport change requires permission from the traveller and provider on the correct side',()=>{
 const [t]=flightPlan({...draft,destination:'DXB',nearDestination:true}).cells
 const exact=fare(t,400)
 const alternate={...exact,legs:[{...exact.legs[0],to:'AUH'},{...exact.legs[1],from:'AUH'}]}
 assert.ok(validOffer(exact,t))
 assert.ok(validOffer({...exact,nearDestination:undefined},t))
 assert.ok(validOffer(alternate,t))
 assert.ok(validOffer({...alternate,legs:[alternate.legs[0],exact.legs[1]]},t))
 assert.ok(validOffer({...alternate,legs:[exact.legs[0],alternate.legs[1]]},t))
 assert.ok(!validOffer(alternate,{...t,nearDestination:false}))
 assert.ok(!validOffer({...alternate,nearDestination:false},t))
 assert.ok(!validOffer({...alternate,destination:'AUH'},t))
 for(const patch of [{from:'DEL'},{to:'CCU'},{to:'123'},{to:undefined},{to:'abc'},{to:'ABCX'}]){
  assert.ok(!validOffer({...alternate,legs:[{...alternate.legs[0],...patch},alternate.legs[1]]},t))
 }
 const changedOrigin={...alternate,nearOrigin:true,legs:[{...alternate.legs[0],from:'DEL'},{...alternate.legs[1],to:'BOM'}]}
 assert.ok(!validOffer(changedOrigin,t))
 assert.ok(!validOffer({...changedOrigin,nearOrigin:false},{...t,nearOrigin:true}))
 assert.ok(validOffer(changedOrigin,{...t,nearOrigin:true}))
 const [m]=flightPlan(multi).cells
 const multiFare=fare(m,200)
 multiFare.legs[1].from='ORY'
 assert.ok(!validOffer({...multiFare,nearDestination:true},{...m,nearDestination:true}))
})

const publicResult=(trip,provider,total)=>({
 sources:[{id:provider.toLowerCase(),status:'ok'}],
 quotes:[{...fare(trip,total),provider,sourceType:'public'}]
})
test('the public date matrix checks Google only for highlighted dates, independently of Wego',async()=>{
 const {scans,calls,row}=deferred()
 const d={...flexible,nearDestination:true}
 const plan=flightPlan(d),[first,anchor]=plan.cells
 const key=cellKey(anchor)
 scans.start(d,plan,'live',null,false,fareChannels([],d.tripType,true))
 const google=calls.find(c=>c.body.provider==='google'),wego=calls.find(c=>c.body.provider==='wego')
 assert.equal(calls.length,2)
 assert.deepEqual(google.body,{...anchor,provider:'google'})
 assert.deepEqual(wego.body,{...anchor,provider:'wego',scan:true})
 assert.deepEqual(row(plan).googleChecking,[key])
 scans.focus(plan,key)
 assert.equal(calls.length,2)
 google.resolve(publicResult(anchor,'Google',750))
 await flush()
 assert.equal(row(plan).completed,0)
 assert.deepEqual(row(plan).googleChecking,[])
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,750)
 scans.focus(plan,key)
 assert.equal(calls.length,2)
 wego.resolve(publicResult(anchor,'Wego',850))
 await flush()
 assert.equal(row(plan).completed,1)
 assert.deepEqual(offersFor(row(plan).items[key],anchor).fares.map(v=>v.total),[750,850])
 assert.equal(row(plan).items[key].live.sources.length,2)
 assert.equal(calls.length,2)
 scans.focus(plan,cellKey(first))
 assert.deepEqual(calls[2].body,{...first,provider:'google'})
 scans.cancel(row(plan).id)
 assert.ok(calls[2].signal.aborted)
 calls[2].resolve(publicResult(first,'Google',550))
 await flush()
 assert.deepEqual(row(plan).googleChecking,[])
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,750)
 scans.clear()
})

test('rapid manual selection cannot let late Google prices overwrite another date or lose Wego offers',async()=>{
 const {scans,calls,row}=deferred()
 const plan=flightPlan(flexible),[first,anchor,last]=plan.cells
 scans.start(flexible,plan,'live',null,false,fareChannels([],flexible.tripType,true))
 const google=calls.find(c=>c.body.provider==='google')
 const wego=calls.find(c=>c.body.provider==='wego')
 wego.resolve(publicResult(anchor,'Wego',980))
 await flush()
 scans.focus(plan,cellKey(last))
 await flush()
 assert.ok(google.signal.aborted)
 assert.deepEqual(calls.at(-1).body,{...last,provider:'google'})
 const superseded=calls.at(-1)
 scans.focus(plan,cellKey(first))
 await flush()
 assert.ok(superseded.signal.aborted)
 assert.deepEqual(calls.at(-1).body,{...first,provider:'google'})
 google.resolve(publicResult(anchor,'Google',50))
 superseded.resolve(publicResult(last,'Google',40))
 calls.at(-1).resolve(publicResult(first,'Google',990))
 await flush()
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,980)
 assert.deepEqual(offersFor(row(plan).items[cellKey(first)],first).fares.map(v=>v.total),[990])
 scans.clear()
})

test('connected Google grid checks do not create additional public pages or paid searches on focus',async()=>{
 const {scans,calls,row}=deferred()
 const plan=flightPlan(flexible)
 scans.start(flexible,plan,'live',null,false,fareChannels([{id:'google',configured:true},{id:'wego',configured:true}],flexible.tripType,true))
 const before=calls.length
 scans.focus(plan,cellKey(plan.cells[2]))
 assert.deepEqual(row(plan).googleChecking,[])
 assert.equal(calls.length,before)
 assert.ok(calls.every(c=>c.path==='/api/flights'))
 scans.clear()
})

const route={...one,origin:'CCU',destination:'DXB',nearDestination:true}
const alternate=destination=>({origin:route.origin,destination})
const nearby={origins:['CCU'],destinations:['DXB','SHJ','AUH'],unresolved:[],
 alternatives:[alternate('SHJ'),alternate('AUH')]}
const progress=(checked=[],failed=[])=>({...nearby,checkedPairs:checked.map(alternate),failedPairs:failed.map(alternate)})
const nearResult=(trip,destination,total)=>{
 const data=publicResult(trip,'Wego',total)
 data.quotes[0].legs[0].to=destination
 return data
}

test('the direct search flag goes only to public Google and leaves the full fare inventory available',async()=>{
 const {scans,calls,row}=deferred()
 const d={...route,filters:{stops:[0],maxPrice:750}}
 const plan=flightPlan(d),[trip]=plan.cells
 assert.equal(plan.key,flightPlan(route).key)
 const channels=fareChannels([{id:'google',configured:true}],d.tripType,false,d)
 scans.start(d,plan,'live',null,false,channels)
 assert.deepEqual(calls.find(c=>c.path==='/api/flights').body,trip)
 assert.deepEqual(calls.find(c=>c.body.provider==='wego').body,{...trip,provider:'wego'})
 assert.deepEqual(calls.find(c=>c.body.provider==='google').body,{...trip,provider:'google',nonstop:true})
 const google=publicResult(trip,'Google',690)
 google.quotes[0].legs[0].stops=0
 for(const c of calls)c.resolve(c.body.provider==='google'?google:c.body.provider==='wego'?publicResult(trip,'Wego',620):{quotes:[]})
 await flush()
 const restored=row(flightPlan(route)).items[cellKey(trip)]
 assert.deepEqual(offersFor(restored,trip).fares.map(v=>v.legs[0].stops),[1,0])
 scans.clear()
})

for(const stops of [[0],[0,1],[]])test('focused Google dates respect the direct switch for stops '+JSON.stringify(stops),async()=>{
 const {scans,calls}=deferred()
 const d={...route,startMode:'around',startFlex:1,filters:{stops}}
 const plan=flightPlan(d),[first,anchor]=plan.cells
 const query=trip=>({...trip,provider:'google',...(stops.length===1&&{nonstop:true})})
 scans.start(d,plan,'live',null,false,fareChannels([],d.tripType,true,d))
 const google=calls.find(c=>c.body.provider==='google')
 assert.deepEqual(google.body,query(anchor))
 assert.deepEqual(calls.find(c=>c.body.provider==='wego').body,{...anchor,scan:true,provider:'wego'})
 google.resolve(publicResult(anchor,'Google',810))
 await flush()
 scans.focus(plan,cellKey(first))
 assert.deepEqual(calls.at(-1).body,query(first))
 scans.clear()
})

test('provider-supplied alternatives share the Wego window and keep the original seller data',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 const live=()=>row(plan).items[cellKey(trip)].live
 scans.start(route,plan,'live',null,false,fareChannels([],route.tripType,false,route))
 assert.equal(calls.length,2)
 const main=calls.find(c=>c.body.provider==='wego')
 const google=calls.find(c=>c.body.provider==='google')
 const page={...publicResult(trip,'Google',1100),nearby}
 page.sources[0].searchUrl='https://www.google.com/travel/flights'
 google.resolve(page)
 await flush()
 assert.deepEqual(live().nearby,progress())
 assert.equal(live().googleSearchUrl,page.sources[0].searchUrl)
 const primary={...publicResult(trip,'Wego',1000),nearby,cursor:'first',sellers:[{name:'Air',cursor:'agent'}]}
 main.resolve(primary)
 await flush()
 assert.deepEqual(live().nearby,progress(['DXB']))
 assert.equal(row(plan).total,3)
 assert.equal(row(plan).completed,1)
 assert.equal(row(plan).busy,true)
 assert.equal(row(plan).scan,false)
 t.mock.timers.tick(6199)
 assert.equal(calls.length,2)
 t.mock.timers.tick(1)
 assert.deepEqual(calls[2].body,{...trip,provider:'wego',alternative:alternate('SHJ')})
 calls[2].resolve({...nearResult(trip,'SHJ',900),cursor:'other',sellers:[],nearby})
 await flush()
 assert.deepEqual(live().nearby,progress(['DXB','SHJ']))
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[3].body,{...trip,provider:'wego',alternative:alternate('AUH')})
 const result=nearResult(trip,'AUH',740)
 result.quotes.push(...nearResult(trip,'SHJ',200).quotes)
 calls[3].resolve(result)
 await flush()
 assert.equal(row(plan).busy,false)
 assert.equal(row(plan).completed,3)
 assert.equal(row(plan).total,3)
 assert.equal(live().cursor,'first')
 assert.deepEqual(live().sellers,primary.sellers)
 assert.equal(live().sources.find(s=>s.id==='google').searchUrl,page.sources[0].searchUrl)
 assert.deepEqual(live().nearby,progress(['DXB','SHJ','AUH']))
 assert.deepEqual(live().quotes.map(v=>v.total),[1100,1000,900,740])
 assert.equal(scanSummary(plan,row(plan)).best.offer.legs[0].to,'AUH')
 assert.equal(scanSummary(plan,row(plan)).priced,1)
 scans.clear()
})

test('focused date and its alternatives precede other dates while preserving date scan controls',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred()
 const d={...route,startMode:'around',startFlex:1}
 const plan=flightPlan(d),[,anchor,last]=plan.cells
 scans.start(d,plan,'live',null,false,fareChannels([],d.tripType,true,d))
 calls.find(c=>c.body.provider==='google').resolve(publicResult(anchor,'Google',950))
 calls.find(c=>c.body.provider==='wego').resolve({...publicResult(anchor,'Wego',900),nearby})
 await flush()
 assert.equal(row(plan).total,5)
 assert.equal(row(plan).scan,true)
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[2].body,{...anchor,scan:true,provider:'wego',alternative:alternate('SHJ')})
 scans.focus(plan,cellKey(last))
 assert.deepEqual(calls[3].body,{...last,provider:'google'})
 calls[3].resolve(publicResult(last,'Google',1110))
 calls[2].resolve(nearResult(anchor,'SHJ',845))
 await flush()
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[4].body,{...last,scan:true,provider:'wego'})
 calls[4].resolve({...publicResult(last,'Wego',880),nearby})
 await flush()
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[5].body,{...last,scan:true,provider:'wego',alternative:alternate('SHJ')})
 assert.equal(row(plan).total,7)
 scans.cancel(row(plan).id)
 assert.equal(calls[5].signal.aborted,true)
 calls[5].resolve(nearResult(last,'SHJ',40))
 await flush()
 t.mock.timers.tick(30000)
 assert.equal(calls.length,6)
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,845)
 assert.deepEqual(row(plan).items[cellKey(last)].live.nearby,progress(['DXB']))
 scans.clear()
})

for(const failure of ['paused','rate limit','http'])test('nearby '+failure+' stops queued alternatives without dropping earlier results',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 scans.start(route,plan,'live',null,false,fareChannels([],route.tripType,false,route))
 calls.find(c=>c.body.provider==='google').resolve(publicResult(trip,'Google',990))
 calls.find(c=>c.body.provider==='wego').resolve({...publicResult(trip,'Wego',820),nearby})
 await flush()
 t.mock.timers.tick(6200)
 if(failure==='paused')calls[2].resolve({wegoWaitMs:19000,sources:[{id:'wego',status:'unavailable'}]})
 if(failure==='rate limit')calls[2].resolve({sources:[{id:'wego',status:'error',note:'Too many requests.'}]})
 if(failure==='http')calls[2].reject(Object.assign(new Error('Rate limit'),{status:429}))
 await flush()
 t.mock.timers.tick(100000)
 assert.equal(calls.length,3)
 assert.equal(row(plan).busy,false)
 assert.ok(row(plan).stopped)
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress(['DXB'],['SHJ']))
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,820)
 scans.clear()
})

test('nearby partner checks add public coverage without repeating a paid search or duplicating results',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 const partners=['google','wego'].map(id=>({id,configured:true}))
 const channels=fareChannels(partners,route.tripType,false,route)
 assert.deepEqual(channels,{partners:['google','wego'],sites:['wego','google']})
 scans.start(route,plan,'live',null,true,channels)
 const google=publicResult(trip,'Google',900)
 const wego=publicResult(trip,'Wego',850)
 const restricted={...nearby,alternatives:[alternate('AUH'),alternate('AUH'),
  alternate('DXB'),alternate('QQQ'),alternate('12!'),{origin:'DEL',destination:'SHJ'}]}
 calls.find(c=>c.body.provider==='google').resolve({...google,searchUrl:'https://www.google.com/travel/flights'})
 calls.find(c=>c.body.provider==='wego').resolve({...wego,nearby:restricted})
 calls.find(c=>c.path==='/api/flights').resolve({quotes:[...google.quotes,...wego.quotes].map(v=>({...v,sourceType:'supplier'})),
  sources:[{id:'google',status:'ok'},{id:'wego',status:'ok'}]})
 await flush()
 t.mock.timers.tick(6200)
 assert.equal(calls.length,4)
 assert.equal(calls[3].body.alternative.destination,'AUH')
 calls[3].resolve(nearResult(trip,'AUH',700))
 await flush()
 const live=row(plan).items[cellKey(trip)].live
 assert.equal(row(plan).total,2)
 assert.equal(live.sources.length,2)
 assert.equal(live.quotes.length,3)
 assert.equal(live.quotes.filter(v=>v.sourceType==='supplier').length,2)
 assert.equal(calls.filter(c=>c.path==='/api/flights').length,1)
 scans.clear()
})

test('the same price with different baggage terms remains independently filterable',async()=>{
 const {scans,calls,row}=deferred(),plan=flightPlan(one),[trip]=plan.cells
 scans.start(one,plan,'live',null,false,fareChannels([],one.tripType))
 const data=publicResult(trip,'Wego',720)
 data.quotes.push({...data.quotes[0],baggage:{checked:'20 kg'}})
 calls.find(c=>c.body.provider==='wego').resolve(data)
 calls.find(c=>c.body.provider==='google').resolve({quotes:[]})
 await flush()
 assert.deepEqual(row(plan).items[cellKey(trip)].live.quotes.map(v=>v.baggage?.checked),[undefined,'20 kg'])
 scans.clear()
})

for(const failure of ['no match','timeout','unavailable','http','empty'])test('nearby '+failure+' does not hide the later nonstop to AUH',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 scans.start(route,plan,'live',null,false,fareChannels([],route.tripType,false,route))
 calls.find(c=>c.body.provider==='google').resolve(publicResult(trip,'Google',940))
 calls.find(c=>c.body.provider==='wego').resolve({...publicResult(trip,'Wego',850),nearby})
 await flush()
 t.mock.timers.tick(6200)
 if(failure==='http')calls[2].reject(Object.assign(new Error('Timed out'),{status:408}))
 else calls[2].resolve({sources:[{id:'wego',
  status:['empty','unavailable'].includes(failure)?failure:'error',
  note:failure==='timeout'?'Wego timed out. Try again.':'Wego could not return matching fares. Please retry.'}]})
 await flush()
 const checked=failure==='empty'?['DXB','SHJ']:['DXB'],failed=failure==='empty'?[]:['SHJ']
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress(checked,failed))
 t.mock.timers.tick(6199)
 assert.equal(calls.length,3)
 t.mock.timers.tick(1)
 assert.equal(calls[3].body.alternative.destination,'AUH')
 const result=nearResult(trip,'AUH',680)
 Object.assign(result.quotes[0].legs[0],{stops:0,airlines:['Air Arabia Abu Dhabi'],flightNumbers:['3L 123']})
 calls[3].resolve(result)
 await flush()
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,680)
 assert.equal(scanSummary(plan,row(plan)).best.offer.legs[0].to,'AUH')
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress([...checked,'AUH'],failed))
 assert.equal(row(plan).busy,false)
 assert.ok(!row(plan).stopped)
 assert.equal(row(plan).completed,3)
 scans.clear()
})

for(const arrival of ['before','after'])test('Google guide arriving '+arrival+' a Wego timeout recovers nearby pairs in a date scan',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred()
 const d={...route,startMode:'around',startFlex:1}
 const plan=flightPlan(d),[,trip]=plan.cells,key=cellKey(trip)
 scans.start(d,plan,'live',null,false,fareChannels([],d.tripType,true,d))
 const google=calls.find(c=>c.body.provider==='google'),wego=calls.find(c=>c.body.provider==='wego')
 const page={...publicResult(trip,'Google',980),nearby,searchUrl:'https://www.google.com/travel/flights'}
 if(arrival==='before'){
  google.resolve(page)
  await flush()
 }
 wego.reject(Object.assign(new Error('Timed out'),{status:408}))
 await flush()
 if(arrival==='after'){
  google.resolve(page)
  await flush()
 }
 const live=()=>row(plan).items[key].live
 assert.deepEqual(live().nearby,progress([],['DXB']))
 assert.equal(live().googleSearchUrl,page.searchUrl)
 assert.equal(row(plan).total,5)
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[2].body.alternative,alternate('SHJ'))
 calls[2].resolve({sources:[{id:'wego',status:'empty'}]})
 await flush()
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[3].body.alternative,alternate('AUH'))
 calls[3].resolve(nearResult(trip,'AUH',680))
 await flush()
 assert.deepEqual(live().nearby,progress(['SHJ','AUH'],['DXB']))
 assert.deepEqual(live().quotes.map(q=>q.total),[980,680])
 assert.equal(row(plan).total,5)
 scans.clear()
})

test('a primary Wego timeout on one date still checks alternatives from its airport guide',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 scans.start(route,plan,'live',null,false,fareChannels([],route.tripType,false,route))
 calls.find(c=>c.body.provider==='google').resolve(publicResult(trip,'Google',910))
 calls.find(c=>c.body.provider==='wego').resolve({sources:[{id:'wego',status:'error',note:'Wego timed out. Try again.'}],nearby})
 await flush()
 assert.equal(row(plan).total,3)
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress([],['DXB']))
 t.mock.timers.tick(6200)
 assert.deepEqual(calls[2].body.alternative,alternate('SHJ'))
 scans.clear()
})

test('a cancelled search cannot restart nearby requests when a late Google guide arrives',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred()
 const d={...route,startMode:'around',startFlex:1}
 const plan=flightPlan(d),[,trip]=plan.cells
 scans.start(d,plan,'live',null,false,fareChannels([],d.tripType,true,d))
 calls.find(c=>c.body.provider==='wego').reject(Object.assign(new Error('Timed out'),{status:408}))
 await flush()
 scans.cancel(row(plan).id)
 const page=calls.find(c=>c.body.provider==='google')
 assert.ok(page.signal.aborted)
 page.resolve({...publicResult(trip,'Google',600),nearby})
 await flush()
 t.mock.timers.tick(30000)
 assert.equal(calls.length,2)
 assert.equal(row(plan).busy,false)
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby.failedPairs,[alternate('DXB')])
 assert.equal(scanSummary(plan,row(plan)).best,null)
 scans.clear()
})

test('a local service refusal cannot launch more pair requests using a Google guide',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 scans.start(route,plan,'live',null,false,fareChannels([],route.tripType,false,route))
 calls.find(c=>c.body.provider==='google').resolve({...publicResult(trip,'Google',930),nearby})
 calls.find(c=>c.body.provider==='wego').reject(Object.assign(new Error('Access denied'),{status:403}))
 await flush()
 t.mock.timers.tick(30000)
 assert.equal(calls.length,2)
 assert.ok(row(plan).stopped)
 assert.equal(row(plan).error,'Access denied')
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,930)
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress([],['DXB']))
 scans.clear()
})

test('a Wego rate limit still pauses the nearby queue when Google already has fares',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),plan=flightPlan(route),[trip]=plan.cells
 scans.start(route,plan,'live',null,false,fareChannels([],route.tripType,false,route))
 calls.find(c=>c.body.provider==='google').resolve(publicResult(trip,'Google',810))
 calls.find(c=>c.body.provider==='wego').resolve({sources:[{id:'wego',status:'error',note:'Wego paused further checks.'}],nearby,wegoWaitMs:12000})
 await flush()
 t.mock.timers.tick(50000)
 assert.equal(calls.length,2)
 assert.ok(row(plan).stopped)
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress([],['DXB']))
 assert.equal(scanSummary(plan,row(plan)).best.offer.total,810)
 scans.clear()
})

test('direct-only searches compare a known nonstop first without losing the other airport',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.now()})
 const {scans,calls,row}=deferred(),d={...route,filters:{stops:[0]}}
 const plan=flightPlan(d),[trip]=plan.cells
 scans.start(d,plan,'live',null,false,fareChannels([],d.tripType,false,d))
 const direct=publicResult(trip,'Google',1500)
 Object.assign(direct.quotes[0].legs[0],{to:'AUH',stops:0})
 calls.find(c=>c.body.provider==='google').resolve(direct)
 calls.find(c=>c.body.provider==='wego').resolve({...publicResult(trip,'Wego',1300),nearby})
 await flush()
 t.mock.timers.tick(6200)
 assert.equal(calls[2].body.alternative.destination,'AUH')
 calls[2].resolve(nearResult(trip,'AUH',1100))
 await flush()
 t.mock.timers.tick(6200)
 assert.equal(calls[3].body.alternative.destination,'SHJ')
 calls[3].resolve(nearResult(trip,'SHJ',1250))
 await flush()
 assert.deepEqual(row(plan).items[cellKey(trip)].live.nearby,progress(['DXB','AUH','SHJ']))
 assert.equal(row(plan).busy,false)
 scans.clear()
})
