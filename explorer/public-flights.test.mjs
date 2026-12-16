import test from 'node:test'
import assert from 'node:assert/strict'
import {publicFlightPrices} from './public-flights.mjs'
const trip = {origin:'CCU',destination:'DXB',market:'IN',adults:2,currency:'AED',tripType:'oneway',start:'2090-01-20'}

test('public fare checks only pass the requested flight and never account or profile fields',async()=>{
  const signal = new AbortController().signal
  for(const provider of ['google','wego']){
    const input={...trip,provider,session:'private',city:'Dubai',passport:'US',personalContext:'do not leak',url:'https://example.org'}
    const valid={provider:provider==='google'?'Google':'Wego',sourceType:'public',total:1599}
    const result=await publicFlightPrices(input,signal,{run:async(query,opts)=>{
      assert.deepEqual(query,{...trip,scan:false})
      assert.equal(opts.signal,signal)
      assert.deepEqual(Object.keys(opts).sort(),['cursor','signal'])
      return {quotes:[valid,{...valid,sourceType:'supplier'},{...valid,provider:'Other'}],note:'test'}
    }})
    assert.deepEqual(result.quotes,[valid])
    assert.equal(result.sources[0].id,provider)
    assert.equal(result.sources[0].status,'ok')
  }
})
test('only intended providers and supported single-date requests reach public adapters',async()=>{
  for(const patch of [{provider:'toString'},{provider:'skyscanner'},{scan:true},{cursor:'other'},{adults:0},
    {tripType:'multi',end:trip.start,secondOrigin:'DXB',secondDestination:'DOH'}]){
    await assert.rejects(publicFlightPrices({...trip,provider:'google',...patch},undefined,{run:async()=>assert.fail()}),{status:400})
  }
})

test('nearby only expands enabled sides using provider-supplied airport groups',async()=>{
  const resolve=async()=>({origins:['CCU','DEL'],destinations:['DXB','SHJ','AUH']})
  const input={...trip,nearDestination:true,provider:'wego',origins:['JFK']}
  const run=async t=>({quotes:[{...t,legs:[{from:t.origin,to:t.destination}],sourceType:'public',provider:'Wego',total:848}]})
  const r=await publicFlightPrices(input,undefined,{resolve,run})
  assert.deepEqual(r.nearby.origins,['CCU'])
  assert.deepEqual(r.nearby.alternatives,[{origin:'CCU',destination:'SHJ'},{origin:'CCU',destination:'AUH'}])
  const next=await publicFlightPrices({...input,alternative:r.nearby.alternatives[1]},undefined,{resolve,run})
  assert.equal(next.quotes[0].destination,'DXB')
  assert.equal(next.quotes[0].legs[0].to,'AUH')
  assert.equal(next.quotes[0].nearDestination,true)
  assert.equal(next.nearby,undefined)
  for(const alternative of [{origin:'JFK',destination:'DXB'},{origin:'DEL',destination:'SHJ'},{origin:'CCU',destination:'KUL'}])
   await assert.rejects(publicFlightPrices({...input,alternative},undefined,{resolve,run:()=>assert.fail()}),{status:400})
  await publicFlightPrices({...input,provider:'google'},undefined,{resolve,run:async (t,o)=>{
    assert.deepEqual(o.origins,['CCU'])
    assert.deepEqual(o.destinations,['DXB','SHJ','AUH'])
    return {}
  }})
})
test('unavailable nearby data leaves the requested route usable and identified',async()=>{
 const r=await publicFlightPrices({...trip,nearOrigin:true,provider:'wego'},undefined,{
   resolve:async()=>{throw Error()},run:async t=>{assert.equal(t.origin,trip.origin);return {}}
 })
 assert.deepEqual(r.nearby.unresolved,['CCU'])
 assert.deepEqual(r.nearby.alternatives,[])
})

test('only Google receives the explicit nonstop constraint and server-approved airports',async()=>{
 const resolve=async()=>({origins:['CCU'],destinations:['DXB','AUH']})
 for(const provider of ['google','wego']){
  const input={...trip,provider,nearDestination:true,nonstop:true,destinations:['DEL'],filters:{passport:'private'}}
  await publicFlightPrices(input,undefined,{resolve,run:async(query,opts)=>{
   assert.equal(opts.nonstop,provider==='google'?true:undefined)
   assert.deepEqual(opts.destinations,provider==='google'?['DXB','AUH']:undefined)
   assert.equal(query.nonstop,undefined)
   assert.equal(query.filters,undefined)
   return {quotes:[]}
  }})
 }
})
