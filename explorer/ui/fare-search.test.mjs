import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {shift,today} from './planner.mjs'
import {cellKey,createFlightScans,flightDraft,flightPlan,offersFor,scanSummary,validOffer} from './fare-search.mjs'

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
