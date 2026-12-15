import {test} from 'node:test'
import assert from 'node:assert/strict'
import {previousPicks,rememberPicks,forgetPicks,restoreSaved,withoutContext} from './search-history.mjs'
import {defaults,detail,costs} from './planner.mjs'
import {researchBody,review,combineTrip,jobKey} from './journey.mjs'
const storage=()=>{const store=new Map();return {getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}}
const from=defaults()
const item={id:'CMB',name:'Galle',lat:6,lng:80,country:'Sri Lanka',start:from.start,end:from.end}
test('recent picks are scoped to one account and expire after seven days without saving profile data',()=>{
 const s=storage()
 const results=rememberPicks(s,'one',[{...item,passport:'secret',personalContext:'notes'},{id:'AUH',country:'UAE'},{id:'DXB',country:'United Arab Emirates'}],1000)
 assert.deepEqual(results,[{id:'CMB',country:'Sri Lanka',time:1000},{id:'AUH',country:'UAE',time:1000}])
 assert.equal(previousPicks(s,'two',2000).length,0)
 assert.equal(previousPicks(s,'one',1000+7*86400000).length,0)
 assert.equal(previousPicks(s,'one',2000).length,2)
 const alt=researchBody(from,'discover',null,'',false,{recent:results,alternatives:true})
 assert.equal(alt.alternatives,true)
 assert.deepEqual(alt.recentDestinations[0],{id:'CMB',country:'Sri Lanka'})
 assert.ok(!researchBody(from,'country',null,'Sri Lanka',false,{recent:results,alternatives:true}).recentDestinations)
 forgetPicks(s,'one')
 assert.equal(previousPicks(s,'one',2000).length,0)
})
test('only opted in travel summaries go to research, never to partner searches or stale saved queries',()=>{
 const off={...from,personalContext:'museum mornings',usePersonalContext:false}
 const on={...off,usePersonalContext:true}
 for(const mode of ['discover','country','prices','itinerary','entry']){
  assert.equal(researchBody(off,mode,item).personalContext,undefined)
  assert.equal(researchBody(on,mode,item).personalContext,on.personalContext)
 }
 assert.doesNotMatch(JSON.stringify(detail(item,on)),/museum/)
 assert.match(review(on).join(' '),/museum/)
 assert.doesNotMatch(review(off).join(' '),/museum/)
 assert.notEqual(jobKey(item,on),jobKey(item,off))
 assert.equal(restoreSaved(on,off).usePersonalContext,false)
 assert.doesNotMatch(JSON.stringify(withoutContext(on)),/museum/)
})
test('targeted entry refresh leaves flights, itinerary and typed costs intact, excludes native currency fee',()=>{
 const data={...item,entered:{food:'300'},costs:{flight:{total:700},visa:{total:90}},days:[{date:item.start}]}
 const entry={visa:'Dates still need confirmation',entryStatus:'check',visaFee:{amount:40,currency:'USD'},costs:{}}
 const next=combineTrip(data,entry,'entry')
 assert.equal(next.visaFee.currency,'USD')
 assert.equal(next.costs.visa,undefined)
 assert.equal(costs(next,from).total,1000)
 assert.deepEqual(next.days,data.days)
 assert.equal(data.costs.visa.total,90)
})

import {api} from './planner.mjs'
test('a ChatGPT error already containing a wait time displays it once and preserves the 429',async t=>{
 const message='ChatGPT reached its usage limit. Please try again in 4 hours.'
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:message},{status:429,headers:{'retry-after':'12970'}}))
 await assert.rejects(api('/api/research',{}),{message,status:429})
})
