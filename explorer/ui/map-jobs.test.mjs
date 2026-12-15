import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {mapJobs} from './map-jobs.mjs'
import {defaults} from './planner.mjs'
import {jobKey} from './journey.mjs'
const q=defaults()
const city=id=>({id,name:id,country:'Vietnam',start:q.start,end:q.end})
function fixture(t){
 const calls=[],results=[]
 const jobs=mapJobs({delay:5,changed(){},onAuth(){},merge:(d,q,res,type,scope)=>results.push([d.id,type,scope]),
  send:(url,body,signal)=>new Promise((resolve,reject)=>calls.push({url,body,signal,finish:()=>resolve({}),reject}))})
 t.after(()=>jobs.dispose())
 return {jobs,calls,results}
}
test('switching tabs and adding another map pick leaves earlier submitted checks queued and scoped',async t=>{
 const {jobs,calls,results}=fixture(t)
 const submit=(id,scope)=>jobs.submit(city(id),q,{enabled:true,scope})
 submit('HAN',1);submit('DAD',1)
 await wait(15)
 submit('SGN',1)
 await wait(15)
 jobs.clearPending(1)
 submit('DAD',2)
 await wait(15)
 assert.equal(calls.length,1)
 assert.equal(calls[0].body.destination.id,'DAD')
 assert.deepEqual(jobs.activity(1),{running:1,queued:1})
 calls[0].finish();await wait(0)
 assert.equal(calls[1].body.destination.id,'SGN')
 assert.equal(jobs.status(2,city('DAD'),q).scheduled,true)
 calls[1].finish();await wait(0)
 calls[2].finish();await wait(0)
 assert.deepEqual(results,[['DAD','prices',1],['SGN','prices',1],['DAD','prices',2]])
})
test('supplier jobs have independent limits, duplicate suppression and isolated cancellation',async t=>{
 const {jobs,calls,results}=fixture(t)
 for(const id of ['HAN','HAN','SGN','DAD'])jobs.submit(city(id),q,{enabled:true,partner:true,scope:7})
 assert.equal(calls.length,2)
 jobs.stopScope(7,jobKey(city('SGN'),q))
 assert.ok(calls[1].signal.aborted)
 assert.equal(calls.length,3)
 for(const c of calls)c.finish()
 await wait(0)
 assert.deepEqual(results,[['HAN','supplier',7],['DAD','supplier',7]])
})
test('a late response cannot cross a sign-out boundary or replace the same trip on a fresh account',async t=>{
 const {jobs,calls,results}=fixture(t)
 const run=()=>jobs.submit(city('SGN'),q,{scope:1,enabled:true,immediate:true})
 run();jobs.stopScope();run()
 calls[0].finish();await wait(0)
 assert.deepEqual(results,[])
 assert.equal(jobs.working(1),'SGN')
 calls[1].finish();await wait(0)
 assert.equal(results.length,1)
})
