import {airports} from './gateways.mjs'
import {marketPatch,api} from './planner.mjs'
import {fareDays,farePair} from './fare-dates.mjs'

const index=new Map(airports.map(a=>[a.id,a]))
export const airportFor=id=>index.get(id)
const types=['return','oneway','multi']
export function flightDraft(q,d){
 const {origin,adults,currency}=q
 const back=d?.route?.returnAirport
 const split=back&&back!==d.id
 return {origin,adults,currency,marketOverride:q.marketOverride||'',destination:d?.id||'',
  start:d?.start||q.start,end:d?.end||q.end,tripType:split?'multi':'return',
  secondOrigin:split?back:'',secondDestination:split?origin:''}
}

export const cellKey=({start,end})=>start+'|'+(end||'')
export function flightPlan(draft){
 const {origin,destination,adults,currency,marketOverride,tripType,secondOrigin,secondDestination}=draft
 const to=airportFor(destination),multi=tripType==='multi',one=tripType==='oneway'
 const {market}=marketPatch(origin,marketOverride)
 const days=fareDays(draft)
 const error=!types.includes(tripType)||!airportFor(origin)?'Choose a departure airport.':
  !to?'Choose an arrival airport.':origin===destination?'Choose two different airports.':
  multi&&(!airportFor(secondOrigin)||!airportFor(secondDestination))?'Choose both airports for the second flight.':
  multi&&secondOrigin===secondDestination?'Choose different airports for the second flight.':days.error
 if(error)return {error,market,cells:[],outbound:[],inbound:[]}
 const {outbound,inbound}=days
 // Only these fields may leave the flight finder. Do not copy the planner profile.
 const route={origin,destination,city:to.name,country:to.country,adults,currency,tripType,market,
  ...(multi&&{secondOrigin,secondDestination})}
 const cells=outbound.flatMap(start=>(one?[null]:inbound).filter(end=>!end||farePair(start,end,tripType))
  .map(end=>({...route,start,...(end&&{end})})))
 return {outbound,inbound,market,cells,key:JSON.stringify([route,outbound,inbound]),
  error:cells.length?'':'Choose a later date for your second flight.'}
}

// Matrix prices are snapshots for an exact group and itinerary. Never combine
// independent one-way fares or rank an incomplete direction as a cheaper trip.
export function validOffer(v,t){
 if(!v||v.kind!=='flight'||v.subtotal||!Number.isFinite(v.total)||v.total<=0||
    v.origin!==t.origin||v.destination!==t.destination||v.start!==t.start||
    (v.end||'')!==(t.end||'')||v.currency!==t.currency||v.adults!==t.adults||
    v.market!==t.market||v.tripType&&v.tripType!==t.tripType)return false
 if(v.expiresAt!=null){
  const time=typeof v.expiresAt==='number'?v.expiresAt:Date.parse(v.expiresAt)
  if(!Number.isFinite(time)||time<=Date.now())return false
 }
 const one=t.tripType==='oneway',multi=t.tripType==='multi'
 if(one!==!!v.oneWay||(one&&v.roundTrip===true)||(!one&&!multi&&v.roundTrip===false))return false
 if(multi&&(v.secondOrigin!==t.secondOrigin||v.secondDestination!==t.secondDestination))return false
 if(v.sourceType==='web')return !v.partial&&!!v.url
 if(v.sourceType!=='supplier'||!Array.isArray(v.legs)||!v.legs.length||v.legs.length>(one?1:2)||
    (!v.partial&&v.legs.length!==(one?1:2)))return false
 return v.legs.every((l,i)=>l?.from===(i?(multi?t.secondOrigin:t.destination):t.origin)&&
   l.to===(i?(multi?t.secondDestination:t.origin):t.destination)&&typeof l.departure==='string'&&l.departure.slice(0,10)===(i?t.end:t.start))
}
export function offersFor(cell,t,order='price'){
 const fare=[],previews=[],references=[]
 for(const v of [...(cell?.live?.quotes||[]),...(cell?.web?.quotes||[])]){
  if(!validOffer(v,t))continue
  if(v.sourceType==='web')references.push(v)
  else if(v.partial)previews.push(v)
  else fare.push(v)
 }
 const price=(a,b)=>a.total-b.total
 const rank=v=>v.legs.reduce((sum,l)=>sum+(Number.isFinite(l[order])?l[order]:Infinity),0)
 return {fares:fare.sort(order==='price'?price:(a,b)=>rank(a)-rank(b)||price(a,b)),previews:previews.sort(price),references:references.sort(price)}
}

export function scanSummary(plan,record){
 let best=null,reference=null,done=0,priced=0
 const prices=new Map()
 for(const t of plan.cells){
  const key=cellKey(t),cell=record?.items[key]
  if(cell?.live||cell?.web||cell?.error)done++
  const {fares,references}=offersFor(cell,t)
  const offer=fares[0]||references[0]
  if(!offer)continue
  prices.set(key,offer)
  if(fares.length){
   priced++
   if(!best||offer.total<best.offer.total)best={key,offer,t}
  }else if(!reference||offer.total<reference.offer.total)reference={key,offer,t}
 }
 return {prices,best:best||reference,done,priced}
}

// One in-memory queue shared across tabs. A cancelled job never publishes a
// late result, even after signing out or reusing the very same dates.
export function createFlightScans(send=api){
 let rows=[],pending=[],running=0,wake,wegoNext=0,wegoRunning=false
 const subscribers=new Set()
 function replace(row,fields){
  const latest=rows.find(r=>r.id===row.id)
  if(!latest)return
  rows=rows.map(r=>r===latest?{...r,...fields}:r)
  subscribers.forEach(fn=>fn())
 }
 function clear(){
  clearTimeout(wake);wegoNext=0
  pending=[]
  for(const row of rows)row.controller?.abort()
  rows=[]
  subscribers.forEach(fn=>fn())
 }
 function cancel(id){
  const row=rows.find(r=>r.id===id)
  if(!row)return
  row.controller?.abort()
  pending=pending.filter(task=>task.row.id!==id)
  replace(row,{busy:false,stopped:true,checking:[],waitUntil:0})
  pump()
 }
 async function worker({row,group,mode}){
  const {signal}=row.controller
  const current=()=>rows.find(r=>r.id===row.id)
  const keys=group.map(cellKey)
  if(signal.aborted||!current())return
  replace(row,{waitUntil:0,checking:[...current().checking,...keys]})
  const web=mode==='web'
  // Free the worker immediately even if a transport delays its abort reply.
  let release
  const stopped=new Promise(resolve=>{release=()=>resolve(null)})
  signal.addEventListener('abort',release,{once:true})
  try{
   const path=web?'/api/flights/research':'/api/flights'
   const body=web?(group.length===1?group[0]:{trips:group}):{...group[0],...(row.total>1&&{scan:true})}
   const data=await Promise.race([send(path,body,signal),stopped])
   if(signal.aborted||!current())return
   if(row.wego&&Number.isFinite(data.wegoWaitMs)){
    wegoNext=Date.now()+Math.min(86400000,Math.max(0,data.wegoWaitMs))+150
   }
   const items={...current().items}
   for(const trip of group){
    const key=cellKey(trip)
    const quotes=(data.quotes||[]).filter(v=>validOffer(v,trip))
    items[key]={...items[key],error:'',[mode]:{quotes,sources:web?[]:data.sources||[]}}
   }
   const sources=web?[...new Map([...current().sources,...(data.sources||[])].map(v=>[v.url,v])).values()]:current().sources
   replace(row,{items,sources})
   const connected=(data.sources||[]).filter(s=>s.status!=='unconfigured')
   if(!web&&connected.length&&connected.every(s=>s.status==='error'||s.status==='unavailable')&&
     connected.every(s=>/rate limit|try again|too many|pause/i.test(s.note||''))){
    replace(row,{error:'Suppliers paused further checks. Try again later.'})
    cancel(row.id)
   }
  }catch(e){
   if(signal.aborted||!current())return
   const items={...current().items}
   for(const key of keys)items[key]={...items[key],error:e.message}
   replace(row,{items,error:e.message})
   if([400,401,403,429,503].includes(e.status)||!e.status)cancel(row.id)
  }finally{
   signal.removeEventListener('abort',release)
   if(!signal.aborted&&current()){
    const completed=current().completed+group.length
    replace(row,{completed,busy:completed<row.total,checking:current().checking.filter(k=>!keys.includes(k))})
   }
  }
 }
 function pump(){
  clearTimeout(wake)
  while(running<2&&pending.length){
   // A Wego window applies to this connection, across all scans. Wait for
   // the remaining allowance before starting another date, never retry a 429.
   const at=pending.findIndex(t=>!t.row.wego||!wegoRunning&&Date.now()>=wegoNext)
   if(at<0){
    if(!wegoRunning){
     const next=pending[0].row
     replace(next,{waitUntil:wegoNext})
     wake=setTimeout(pump,Math.max(1,wegoNext-Date.now()))
    }
    return
   }
   const [task]=pending.splice(at,1)
   if(task.row.wego){
    wegoRunning=true
    wegoNext=Date.now()+6200
   }
   running++
   worker(task).finally(()=>{
    if(task.row.wego)wegoRunning=false
    running--;pump()
   })
  }
 }
 function start(draft,plan,mode,only=null,withWego=false){
  if(plan.error||!plan.cells.length)return
  const old=rows.find(r=>r.key===plan.key)
  if(old?.busy)return
  const cells=only?plan.cells.filter(t=>cellKey(t)===only):plan.cells
  if(!cells.length)return
  const items={...old?.items}
  for(const trip of cells){
   const key=cellKey(trip)
   items[key]={...items[key],error:''}
   delete items[key][mode]
  }
  const row={key:plan.key,wego:withWego&&mode==='live'&&draft.tripType!=='multi',id:Symbol(),controller:new AbortController(),draft,items,mode,busy:true,checking:[],
    total:cells.length,completed:0,sources:mode==='web'?[]:old?.sources||[]}
  const other=rows.filter(r=>r!==old)
  // Keep recent results for comparison, and never evict outstanding work.
  rows=[row,...other.filter((r,i)=>r.busy||i<7)]
  const size=mode==='web'?49:1
  for(let i=0;i<cells.length;i+=size)pending.push({row,mode,group:cells.slice(i,i+size)})
  subscribers.forEach(fn=>fn())
  pump()
 }
 return {snapshot:()=>rows,subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)},clear,cancel,start}
}
