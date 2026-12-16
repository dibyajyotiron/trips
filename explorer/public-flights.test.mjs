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
