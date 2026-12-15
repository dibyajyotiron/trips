import {keyFor} from './planner.mjs'
import {resolveCountry} from './countries.mjs'

// Every exploration owns an immutable query, destination state and its own
// navigation. The store is created once per window and never serialized.
export function createExplorations(initialQuery){
 const listeners=new Set()
 let next=1,epoch=0,active=null
 const create=(q,fields={})=>({
  id:next++,q,results:[],listArea:'',active:null,pick:'',failure:null,recent:[],
  viewed:new Map(),tabs:new Map(),title:'',notice:'',...fields
 })
 const initial=q=>{
  const row=create(q)
  return {rows:[row],current:row,jobs:[]}
 }
 let state=initial(initialQuery)
 const publish=changes=>{
  state={...state,...changes}
  for(const notify of listeners)notify()
 }
 const row=id=>state.rows.find(item=>item.id===id)
 const patch=(id,fields)=>{
  const previous=row(id)
  if(!previous)return
  const updated={...previous,...(typeof fields==='function'?fields(previous):fields)}
  publish({rows:state.rows.map(item=>item===previous?updated:item),current:state.current===previous?updated:state.current})
  return updated
 }
 const focus=id=>{
  const item=row(id)
  if(item)publish({current:item})
 }
 const start=(q,fields={})=>{
  const item=create(q,fields)
  publish({rows:[item,...state.rows],current:item})
  return item
 }
 const reset=q=>{
  ++epoch
  active?.abort()
  active=null
  publish(initial(q))
 }
 const pending=id=>state.jobs.some(job=>job.scope===id)
 function remove(id){
  if(pending(id)||state.rows.length===1)return false
  const rows=state.rows.filter(item=>item.id!==id)
  publish({rows,current:state.current.id===id?rows[0]:state.current})
  return true
 }
 function cancelWhere(match){
  if(!state.jobs.some(match))return
  if(match(state.jobs[0])){active?.abort();active=null}
  publish({jobs:state.jobs.filter(job=>!match(job))})
  pump()
 }
 const cancel=id=>cancelWhere(job=>job.id===id)
 function enqueue(task){
  if(!row(task.scope)||state.jobs.some(job=>job.scope===task.scope&&job.key===task.key))return false
  const job={...task,id:next++}
  publish({jobs:[...state.jobs,job]})
  pump()
  return true
 }
 // One interactive research request at a time. A blocked, cancelled or
 // expired response can never write into a different search or account.
 async function pump(){
  if(active||!state.jobs.length)return
  const job=state.jobs[0],controller=new AbortController(),generation=epoch
  active=controller
  const valid=()=>!controller.signal.aborted&&epoch===generation&&!!row(job.scope)
  try{
   const value=await job.request(controller.signal)
   if(valid())job.complete(value,row(job.scope))
  }catch(error){
   if(valid())await job.fail(error,row(job.scope),controller.signal)
  }finally{
   if(active===controller){
    active=null
    publish({jobs:state.jobs.filter(item=>item!==job)})
    pump()
   }
  }
 }
 return {snapshot:()=>state,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},row,patch,start,focus,reset,pending,enqueue,cancel,cancelWhere,remove}
}

export function putDestination(row,d){
 const key=keyFor(d,row.q)
 const match=v=>v&&keyFor(v,row.q)===key
 const recent=d.atlas?[d,...row.recent.filter(v=>!match(v))].slice(0,6):row.recent
 return {active:match(row.active)?d:row.active,results:row.results.map(item=>match(item)?d:item),
  viewed:new Map(row.viewed).set(key,d),recent}
}

const countryKey=place=>resolveCountry(place.country)?.code||place.country?.trim().toLowerCase()||place.id
export function distinctCountries(...lists){
 const seen=new Set()
 return lists.flat().filter(place=>{
  const key=countryKey(place)
  if(seen.has(key))return false
  seen.add(key)
  return true
 })
}

// Keep every original item, including previously entered prices and plans.
export function appendChoices(previous,incoming){
 const countries=new Set(previous.map(countryKey))
 const airports=new Set(previous.map(d=>d.id))
 const extra=distinctCountries(incoming).filter(d=>{
  if(countries.has(countryKey(d))||airports.has(d.id))return false
  airports.add(d.id)
  return true
 })
 return [...previous,...extra]
}
