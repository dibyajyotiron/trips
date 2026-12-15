import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {createStorage} from './storage.mjs'
import {tripText,defaults} from './planner.mjs'

const native=postMessage=>({
 webkit:{messageHandlers:{tripsVault:{postMessage}}},
 get localStorage(){throw Error('Native must never access browser storage')},
 get sessionStorage(){throw Error('Native must never access browser storage')}
})
const prefs='trips.v3.prefs.local'
const auto='trips.v3.auto.3d3f698b-1423-49c7-a5c7-1a9a7533c269'

test('Only approved, valid JSON records can enter the native vault',async()=>{
 const storage=createStorage(),calls=[]
 await storage.initialize(native(async message=>{
  calls.push(message)
  return message.action==='load'?{[auto]:'false'}:true
 }))
 assert.equal(storage.snapshot().mode,'encrypted')
 assert.equal(storage.getItem(auto),'false')
 for(const [key,data] of [[prefs,'[]'],[auto,'{}'],['trips.v3.intent','{}'],['trips.v3.draft.local','{}'],['trips.v3.prefs.random','{}'],['__proto__','{}'],['trips.v3.suggestions.local','{']]){
  assert.throws(()=>storage.setItem(key,data))
 }
 storage.setItem(prefs,'{}')
 storage.drafts.set('local',{notes:'Private text'})
 await setImmediate()
 assert.deepEqual(calls,[{action:'load'},{action:'set',key:prefs,value:'{}'}])
})

test('A failed or malformed load blocks future writes and never installs a partial profile',async()=>{
 for(const reply of [null,false,{[prefs]:'{}',[auto]:'bogus'},new Error('Denied')]){
  const storage=createStorage(),calls=[]
  await storage.initialize(native(async message=>{
   calls.push(message)
   if(reply instanceof Error)throw reply
   return reply
  }))
  assert.equal(storage.snapshot().mode,'failed')
  assert.equal(storage.getItem(prefs),null)
  storage.setItem(auto,'true')
  assert.equal(storage.getItem(auto),'true')
  await setImmediate()
  assert.deepEqual(calls,[{action:'load'}])
 }
})
test('Native writes stay ordered. A rejected write stops the queue and notifies the UI.',async()=>{
 let release
 const storage=createStorage(),submitted=[],updates=[]
 const unsubscribe=storage.subscribe(()=>updates.push(storage.snapshot().mode))
 await storage.initialize(native(async({action,value})=>{
  if(action==='load')return {}
  submitted.push(value)
  if(submitted.length===1)return new Promise(resolve=>{release=resolve})
  throw Error('Storage unavailable')
 }))
 storage.setItem(auto,'true')
 storage.setItem(auto,'false')
 storage.setItem(prefs,'{}')
 await setImmediate()
 assert.deepEqual(submitted,['true'])
 release(true)
 await setImmediate()
 assert.deepEqual(submitted,['true','false'])
 assert.deepEqual(updates,['encrypted','failed'])
 assert.equal(storage.getItem(prefs),'{}')
 unsubscribe()
})
test('Missing native bridge or blocked browser storage gives a usable memory session',async()=>{
 const storage=createStorage()
 await storage.initialize({navigator:{userAgent:'WebKit TripsDesktop/1.0'}})
 assert.equal(storage.snapshot().mode,'failed')
 const web=createStorage()
 await web.initialize({get localStorage(){throw Error('Blocked')},get sessionStorage(){throw Error('Blocked')}})
 assert.deepEqual(web.snapshot(),{mode:'memory',legacy:'blocked'})
 web.setItem(prefs,'{}')
 assert.equal(web.getItem(prefs),'{}')
})

test('Copy preview omits personal fields, visa text and links',()=>{
 const q={...defaults(),notes:'private notes',personalContext:'private context',passport:'private citizenship',residence:'private residence'}
 const d={name:'Paris',id:'CDG',country:'France',start:q.start,end:q.end,why:'private preference',visa:'private check',visaUrl:'https://example.org/private',costs:{visa:{total:40,url:'https://example.org/private'}},days:[{date:q.start,title:'Market day',places:['Old town'],activities:['Walk'],sources:[{url:'https://example.org/private'}]}]}
 const text=tripText(d,q)
 assert.match(text,/Market day/)
 assert.doesNotMatch(text,/private|https:/)
})
