import {api,detail} from './planner.mjs'
import {jobKey,researchBody} from './journey.mjs'

// Each exploration owns its map checks. Navigation can dismiss a brief hover,
// but only an explicit stop, logout or disposal cancels a submitted request.
export function mapJobs({changed,merge,onAuth,send=api,delay=1250}){
 const tasks=new Map(), states=new Map()
 const idOf=(scope,key)=>JSON.stringify([scope,key])
 const patch=(id,fields)=>{
  states.set(id,{...states.get(id),...fields})
  changed()
 }
 function drop(task,notify=true){
  if(!tasks.delete(task.id))return
  clearTimeout(task.timer)
  task.controller.abort()
  if(notify)patch(task.row,task.partner?{prices:false}:{research:false,scheduled:false})
 }
 function clearPending(scope){
  for(const task of tasks.values())if(task.scope===scope&&task.phase==='preview')drop(task)
 }
 function stopScope(scope,key){
  for(const task of tasks.values()){
   if(scope!==undefined&&task.scope!==scope)continue
   if(key!==undefined&&task.key!==key)continue
   drop(task,false)
  }
  for(const id of states.keys()){
   const [group,row]=JSON.parse(id)
   if((scope===undefined||group===scope)&&(key===undefined||row===key))states.delete(id)
  }
  changed()
  pump()
 }
 function pump(){
  // Keep supplier lookups bounded independently from ChatGPT work.
  let research=1,prices=2
  for(const t of tasks.values())if(t.phase==='running'){if(t.partner)prices--;else research--}
  for(const task of tasks.values()){
   if(task.phase!=='queued'||(task.partner?prices:research)<=0)continue
   if(task.partner)prices--;else research--
   task.phase='running'
   execute(task)
  }
 }
 async function execute(task){
  const {partner,d,q,row,id,scope,separate,controller}=task
  patch(row,partner?{prices:true,providerError:''}:{research:true,scheduled:false,error:'',planLimit:false})
  try{
   const result=await send(partner?'/api/quotes':'/api/research',
    partner?detail(d,q):researchBody(q,'prices',d,null,separate),controller.signal)
   if(result&&tasks.get(id)===task)merge(d,q,result,partner?'supplier':'prices',scope)
  }catch(e){
   if(tasks.get(id)!==task)return
   if(partner)patch(row,{providerError:e.message})
   else{
    const planLimit=e.status===429
    // Don't spend additional requests after a provider refused the first.
    if(planLimit)for(const t of tasks.values()){
     if(t===task||t.partner||t.phase==='running')continue
     drop(t,false)
     patch(t.row,{scheduled:false,error:e.message,planLimit})
    }
    patch(row,{error:e.message,planLimit})
    if(e.status===401||e.status===403)onAuth()
   }
  }finally{
   if(tasks.get(id)===task){
    tasks.delete(id)
    patch(row,partner?{prices:false}:{research:false,scheduled:false})
    pump()
   }
  }
 }
 function submit(d,q,{scope,partner=false,enabled,immediate=false,online=false}){
  const key=jobKey(d,q),row=idOf(scope,key),id=(partner?'price:':'ai:')+row
  if(!partner)clearPending(scope)
  if(!enabled||tasks.has(id))return
  if(!immediate&&(partner?Date.now()-d.partnerTime<300000:(d.researchedAt||states.get(row)?.error)))return
  const task={scope,key,row,id,d,q,partner,separate:!!online,controller:new AbortController(),
   phase:immediate||partner?'queued':'preview'}
  tasks.set(id,task)
  patch(row,partner?{prices:true,providerError:''}:{scheduled:true,error:'',planLimit:false})
  if(task.phase==='preview')task.timer=setTimeout(()=>{
   if(tasks.get(id)!==task)return
   task.phase='queued'
   changed()
   pump()
  },delay)
  else pump()
 }
 function activity(scope){
  const result={running:0,queued:0}
  for(const t of tasks.values())if(t.scope===scope)result[t.phase==='running'?'running':'queued']++
  return result
 }
 return {
  submit,stopScope,clearPending,activity,
  status:(scope,d,q)=>d?states.get(idOf(scope,jobKey(d,q)))||{}:{},
  working:scope=>[...tasks.values()].find(t=>t.scope===scope&&!t.partner&&t.phase==='running')?.d.name||'',
  dispose(){for(const task of tasks.values())drop(task,false);states.clear()}
 }
}
