import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveAirports} from './airport-alternatives.mjs'

const trip={origin:'LHR',destination:'JFK',tripType:'oneway'}
const html=t=>new Response(t,{headers:{'content-type':'text/html; charset=utf-8'}})
const fixture=(city,codes)=>html('<h2>Other routes (BOS)</h2><h2 class="title">Popular airports near '+city+
  '</h2>'+codes.map(v=>'<div>Airport <span dir="ltr">('+v+')</span></div>').join('')+
  '<h2>Other cities</h2><span>(SEA)</span>')

test('no city request without a toggle, with unsupported airports, or on a multi-city search',async()=>{
  let calls=0
  const fetchImpl=async()=>{calls++}
  for(const v of [trip,{...trip,tripType:'multi',nearOrigin:true,nearDestination:true}]){
    assert.deepEqual(await resolveAirports(v,{fetchImpl}),{origins:['LHR'],destinations:['JFK'],unresolved:[],archived:[]})
  }
  const unknown=await resolveAirports({...trip,origin:'ZZZ',nearOrigin:true},{fetchImpl})
  assert.deepEqual(unknown.unresolved,['ZZZ'])
  assert.equal(calls,0)
})

test('one public, city-only directory request per selected side, with vendor order and a primary anchor',async()=>{
  const requests=[]
  const fetchImpl=async(url,opts)=>{
    requests.push({url,opts})
    if(url.endsWith('london.html')) return fixture('London',['LGW','LHR','LGW','STN','123','JFK','pqr','LTN','LCY','SEN'])
    return fixture('New York',['EWR','JFK','LGA'])
  }
  const data=await resolveAirports({...trip,nearOrigin:true,nearDestination:true,
    url:'https://example.net',notes:'private',passport:'secret',start:'2090-12-02',city:'Buenos Aires'},{fetchImpl})
  assert.deepEqual(data,{origins:['LHR','LGW','STN','LTN','LCY'],destinations:['JFK','EWR','LGA'],unresolved:[],archived:[]})
  assert.deepEqual(requests.map(v=>v.url),[
    'https://www.google.com/travel/flights/flights-to-london.html',
    'https://www.google.com/travel/flights/flights-to-new-york.html'
  ])
  for(const {opts} of requests){
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.referrerPolicy,'no-referrer')
    assert.deepEqual(opts.headers,{accept:'text/html'})
  }
  const again=await resolveAirports({...trip,origin:'LGW',nearOrigin:true},{fetchImpl})
  assert.deepEqual(again.origins,['LGW','LHR','STN','LTN','LCY'])
  assert.deepEqual(again.destinations,['JFK'])
  assert.equal(requests.length,2)
})

test('guides for a different city, wrong airport, malformed or oversized documents never supply alternatives',async()=>{
  const q={...trip,origin:'GVA',nearOrigin:true}
  for(const response of [
    ()=>fixture('London',['GVA','BSL']),
    ()=>fixture('Geneva',['YUL','YYZ']),
    ()=>html('<h2>Other airports</h2><span>(GVA)</span><span>(BSL)</span>'),
    ()=>new Response('other',{status:403}),
    ()=>new Response('other',{status:302}),
    ()=>new Response('other',{headers:{'content-type':'text/html','content-length':'6000001'}}),
    ()=>new Response('other',{headers:{'content-type':'application/json'}}),
    ()=>{throw Error('private details')}
  ]){
    const data=await resolveAirports(q,{fetchImpl:response})
    assert.deepEqual(data,{origins:['GVA'],destinations:['JFK'],unresolved:['GVA'],archived:[]})
  }
})

test('missing airport section can use the dated provider snapshot for the exact named city',async()=>{
  const data=await resolveAirports({...trip,destination:'DXB',nearDestination:true},{fetchImpl:async()=>html('<h2>When to fly</h2>')})
  assert.deepEqual(data,{origins:['LHR'],destinations:['DXB','SHJ','AUH','FJR'],unresolved:[],archived:['DXB']})
})

test('back off city lookups on upstream throttling and do not retry once per date',async()=>{
  let count=0
  const fetchImpl=()=>{count++;return new Response(null,{status:429,headers:{'retry-after':'120'}})}
  for(const origin of ['GVA','GVA','CPH','LGW']){
    const data=await resolveAirports({...trip,origin,nearOrigin:true},{fetchImpl})
    assert.equal(data.origins[0],origin)
  }
  assert.equal(count,1)
})

test('concurrent scans share only the airport guide and cancellation is scoped',async()=>{
  let complete,requestSignal,calls=0
  const fetchImpl=(_,opts)=>new Promise(resolve=>{calls++;complete=resolve;requestSignal=opts.signal})
  const first=new AbortController()
  const q={...trip,nearDestination:true}
  const a=resolveAirports(q,{fetchImpl,signal:first.signal})
  const b=resolveAirports(q,{fetchImpl})
  first.abort()
  await assert.rejects(a,{name:'AbortError'})
  assert.equal(requestSignal.aborted,false)
  complete(fixture('New York',['JFK','EWR']))
  assert.deepEqual((await b).destinations,['JFK','EWR'])
  assert.equal(calls,1)
  const last=new AbortController()
  const c=resolveAirports({...trip,nearOrigin:true},{fetchImpl,signal:last.signal})
  last.abort()
  await assert.rejects(c,{name:'AbortError'})
  assert.equal(requestSignal.aborted,true)
  assert.equal(calls,2)
})
