import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {appendChoices,createExplorations,putDestination} from './explorations.mjs'
import {defaults} from './planner.mjs'

const q=defaults(), first={id:'SGN',name:'Ho Chi Minh City',country:'Vietnam',start:q.start,end:q.end}
test('Append preserves every prior option and filters new duplicate countries and airports',()=>{
 const before=[first,{...first,id:'HAN',name:'Hanoi'}]
 const place={id:'ICN',name:'Seoul',country:'South Korea'}
 assert.deepEqual(appendChoices(before,[{...first,country:'Viet Nam',id:'DAD'},place,place,{...place,country:'Japan'}]),[...before,place])
})
test('Cancelling queued or running work stops only that job and ignores stale network replies',async()=>{
 const store=createExplorations(q),first=store.snapshot().current,second=store.start({...q,origin:'DXB'})
 const calls=[],received=[]
 function submit(scope,key){
  return store.enqueue({scope,key,request:signal=>new Promise(resolve=>calls.push({signal,resolve})),complete:value=>received.push(value),fail:assert.fail})
 }
 assert.ok(submit(first.id,'one'))
 assert.equal(submit(first.id,'one'),false)
 submit(second.id,'two')
 submit(second.id,'three')
 assert.equal(calls.length,1)
 store.cancel(store.snapshot().jobs[1].id)
 assert.equal(calls.length,1)
 store.cancel(store.snapshot().jobs[0].id)
 assert.equal(calls[0].signal.aborted,true)
 assert.equal(calls.length,2)
 calls[0].resolve('stale')
 calls[1].resolve('new')
 await setImmediate()
 assert.deepEqual(received,['new'])
 assert.equal(store.snapshot().jobs.length,0)
})
test('Background failures stay with their query, leave other work running and preserve the foreground choice',async()=>{
 const store=createExplorations(q),a=store.snapshot().current,b=store.start({...q,origin:'CDG'})
 const request=async()=>{throw Error('Provider unavailable')}
 store.enqueue({scope:a.id,key:'one',request,fail:e=>store.patch(a.id,{failure:e.message})})
 store.enqueue({scope:b.id,key:'two',request:async()=>[first],complete:results=>store.patch(b.id,{results}),fail:assert.fail})
 await setImmediate()
 assert.equal(store.row(a.id).failure,'Provider unavailable')
 assert.equal(store.snapshot().current.failure,null)
 assert.deepEqual(store.snapshot().current.results,[first])
 store.patch(b.id,putDestination(store.row(b.id),{...first,entered:{flight:650}}))
 store.focus(a.id)
 assert.equal(store.row(b.id).results[0].entered.flight,650)
 assert.equal(store.snapshot().current.results.length,0)
})
