import {useEffect,useRef,useState} from 'react'
import {api,detail} from './planner.mjs'
import {jobKey,researchBody} from './journey.mjs'

// One in-flight ChatGPT check, one pending selection. Browsing a map quickly
// replaces the pending selection before it can use a plan request.
export function useChecks({merge,onAuth}){
 const handlers=useRef({});handlers.current={merge,onAuth}
 const pending=useRef(null),running=useRef(null),supplier=useRef(null)
 const [status,setStatus]=useState({}),[working,setWorking]=useState('')
 const patch=(key,delta)=>setStatus(old=>({...old,[key]:{...old[key],...delta}}))
 const clearPending=()=>{
  const job=pending.current
  if(!job)return
  clearTimeout(job.timer);pending.current=null
  patch(job.key,{scheduled:false})
 }
 function stop(key){
  if(!key||key===pending.current?.key)clearPending()
  if(!key||key===running.current?.key){
   running.current?.abort.abort();running.current=null;setWorking('')
  }
  if(!key||key===supplier.current?.key){
   supplier.current?.abort.abort();supplier.current=null
  }
  if(!key)setStatus({})
  else {patch(key,{scheduled:false,research:false,prices:false});pump()}
 }
 useEffect(()=>()=>{clearTimeout(pending.current?.timer);pending.current=null;running.current?.abort.abort();supplier.current?.abort.abort()},[])
 function pump(){
  if(!pending.current?.ready||running.current)return
  const job=pending.current;pending.current=null;running.current=job
  const {d,q,key,abort,separate}=job
  setWorking(d.name);patch(key,{scheduled:false,research:true,error:''})
  api('/api/research',researchBody(q,'prices',d,null,separate),abort.signal).then(res=>{
   if(res&&!abort.signal.aborted)handlers.current.merge(d,q,res,'prices')
  }).catch(e=>{
   if(abort.signal.aborted)return
   const planLimit=e.status===429
   // A queued automatic check for a different city would hit the same
   // upstream refusal. Keep the trip visible and let the user start a new check.
   if(planLimit&&pending.current&&!pending.current.immediate){
    patch(pending.current.key,{error:e.message,planLimit})
    clearPending()
   }
   patch(key,{error:e.message,planLimit})
   if(e.status===401||e.status===403)handlers.current.onAuth()
  }).finally(()=>{
   if(running.current!==job)return
   running.current=null;setWorking('');patch(key,{research:false});pump()
  })
 }
 function queue(d,q,{online,enabled,immediate=false}){
  const key=jobKey(d,q)
  clearPending()
  if(!enabled||running.current?.key===key||(!immediate&&(d.researchedAt||status[key]?.error)))return
  const job={key,d,q,abort:new AbortController(),ready:immediate,immediate,separate:!!online}
  pending.current=job
  patch(key,{scheduled:true,error:''})
  if(immediate){pump();return}
  job.timer=setTimeout(()=>{job.ready=true;pump()},1250)
 }
 async function prices(d,q,enabled,refresh=false){
  if(!enabled||supplier.current?.key===jobKey(d,q)||(!refresh&&Date.now()-d.partnerTime<300000))return
  if(supplier.current){
   supplier.current.abort.abort()
   patch(supplier.current.key,{prices:false})
  }
  const key=jobKey(d,q),abort=new AbortController()
  supplier.current={key,abort};patch(key,{prices:true,providerError:''})
  try{
   const res=await api('/api/quotes',detail(d,q),abort.signal)
   if(!abort.signal.aborted)handlers.current.merge(d,q,res,'supplier')
  }catch(e){if(!abort.signal.aborted)patch(key,{providerError:e.message})}
  finally{if(supplier.current?.abort===abort){supplier.current=null;patch(key,{prices:false})}}
 }
 return {queue,prices,stop,clearPending,working,forTrip:(d,q)=>d?status[jobKey(d,q)]||{}:{}}
}
