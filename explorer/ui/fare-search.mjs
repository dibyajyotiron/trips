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
  ...(multi&&{secondOrigin,secondDestination}),
  ...(!multi&&draft.nearOrigin===true&&{nearOrigin:true}),
  ...(!multi&&draft.nearDestination===true&&{nearDestination:true})}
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
 if(!['supplier','public'].includes(v.sourceType)||!Array.isArray(v.legs)||!v.legs.length||v.legs.length>(one?1:2)||
    (!v.partial&&v.legs.length!==(one?1:2)))return false
 // The quote echoes the requested route. Each leg shows the actual airports
 // explicitly supplied by the provider, including a possible airport change
 // on the return. Never infer nearby airports from a city or a distance.
 const match=(actual,expected,flag)=>typeof actual==='string'&&/^[A-Z]{3}$/.test(actual)&&
  (actual===expected||!multi&&t[flag]===true&&v[flag]===true)
 return v.legs.every((l,i)=>l&&l.from!==l.to&&
   match(l.from,i?(multi?t.secondOrigin:t.destination):t.origin,i?'nearDestination':'nearOrigin')&&
   match(l.to,i?(multi?t.secondDestination:t.origin):t.destination,i?'nearOrigin':'nearDestination')&&
   typeof l.departure==='string'&&l.departure.slice(0,10)===(i?t.end:t.start))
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

// A date scan doesn't fetch a public Google page for every combination.
// The highlighted itinerary has an independent check in the same queue.
export function fareChannels(suppliers,tripType,scan=false,draft={}){
 const configured=id=>suppliers.some(s=>s.id===id&&s.configured)
 const multi=tripType==='multi'
 const near=draft.nearOrigin===true||draft.nearDestination===true
 const partners=['google','skyscanner',...(!multi?['wego']:[])].filter(configured)
 return {partners,sites:multi?[]:[
   ...(near||!configured('wego')?['wego']:[]),
   ...(!scan&&(near||!configured('google'))?['google']:[])
 ]}
}

export function advertisementsFor(listings=[],trip){
 return listings.filter(v=>v.sourceType==='advertised'&&v.origin===trip.origin&&v.destination===trip.destination&&
   v.tripType===trip.tripType&&v.secondOrigin===trip.secondOrigin&&v.secondDestination===trip.secondDestination&&
   (!v.start&&!v.end||v.start===trip.start&&v.end===trip.end)&&
   (v.scope!=='group'||v.adults===trip.adults)&&v.amount>0&&Number.isFinite(v.amount)&&/^[A-Z]{3}$/.test(v.currency))
}

function mergeQuotes(a=[],b=[]){
 const merged=new Map()
 for(const quote of [...a,...b]){
  const {provider,seller,fareLabel,baggage,total,partial,legs}=quote
  const id=JSON.stringify([provider,seller,fareLabel,baggage,total,!!partial,legs])
  const group=merged.get(id)||new Map()
  // An identical supplier offer supersedes a public estimate. Preserve
  // different baggage, fare terms, and distinct public schedule IDs.
  if(quote.sourceType==='supplier')group.set('supplier',quote)
  else group.set(quote.scheduleId,quote)
  merged.set(id,group)
 }
 return [...merged.values()].flatMap(group=>group.has('supplier')?[group.get('supplier')]:[...group.values()])
}

function mergeSources(previous=[],fresh=[]){
 const result=new Map()
 for(const source of [...previous,...fresh]){
  if(source.status==='unconfigured')continue
  const old=result.get(source.id)
  const best=old?.status==='ok'&&source.status!=='ok'?old:source
  const searchUrl=source.searchUrl||old?.searchUrl
  result.set(source.id,searchUrl?{...best,searchUrl}:best)
 }
 return [...result.values()]
}

function alternativesFor(trip,nearby){
 if((!trip.nearOrigin&&!trip.nearDestination)||trip.tripType==='multi')return []
 const allowed=(id,base,enabled,list)=>id===base||
  (enabled===true&&typeof id==='string'&&/^[A-Z]{3}$/.test(id)&&Array.isArray(list)&&list.includes(id))
 const pairs=new Map()
 for(const {origin,destination} of nearby?.alternatives||[]){
  if(origin===destination||origin===trip.origin&&destination===trip.destination)continue
  if(allowed(origin,trip.origin,trip.nearOrigin,nearby.origins)&&
     allowed(destination,trip.destination,trip.nearDestination,nearby.destinations)){
   pairs.set(origin+destination,{origin,destination})
  }
 }
 return [...pairs.values()]
}

const wegoSource=data=>data?.sources?.find(s=>s.id==='wego')
const throttled=data=>data?.status===429||!!data?.wegoWaitMs||
 /rate.?limit|too many|paus(?:e|ed)|throttl/i.test(wegoSource(data)?.note||'')
const timedOut=error=>error?.status?[408,504].includes(error.status):
 error?.name==='TimeoutError'||/timed? ?out|timeout/i.test(error?.message||'')
const stopsScan=error=>[400,401,403,408,429,503].includes(error.status)||!error.status
function googleFilters(draft){
 const stops=draft?.filters?.stops
 return stops?.length===1&&stops[0]===0?{nonstop:true}:{}
}

// A Google group lists candidate airports. Only a Wego response for an
// individual pair can mark that pair checked, even when no fare was found.
function airportProgress(trip,prior,guide,pair,data){
 const status=wegoSource(data)?.status
 const checked=status==='ok'||status==='empty'||!status&&data?.quotes?.length
 const keep=(!pair||!checked)&&(prior?.checkedPairs?.length||prior?.alternatives?.length)
 const nearby=(keep?prior:guide)||prior||{
  origins:[trip.origin],destinations:[trip.destination],alternatives:[],
  unresolved:[trip.nearOrigin&&trip.origin,trip.nearDestination&&trip.destination].filter(Boolean)
 }
 const checkedPairs=prior?.checkedPairs||[],failedPairs=prior?.failedPairs||[]
 const progress={...nearby,checkedPairs,failedPairs}
 if(!pair)return progress
 const {origin,destination}=pair
 const key=checked?'checkedPairs':'failedPairs'
 return {...progress,[key]:[...progress[key],{origin,destination}]}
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
  for(const row of rows){row.controller.abort();row.googleController?.abort()}
  rows=[]
  subscribers.forEach(fn=>fn())
 }
 function cancel(id,keepGoogle=false){
  const row=rows.find(r=>r.id===id)
  if(!row)return
  row.controller.abort()
  if(!keepGoogle)row.googleController?.abort()
  pending=pending.filter(task=>task.row.id!==id||keepGoogle&&task.mode==='google')
  replace(row,{busy:false,stopped:true,checking:[],...(!keepGoogle&&{googleChecking:[],googleController:null}),waitUntil:0})
  pump()
 }
 function publish(rowsNext){
  rows=rowsNext.filter((r,i)=>r.busy||r.googleChecking.length||i<8)
  subscribers.forEach(fn=>fn())
 }
 function prioritize(row,key){
  const matches=task=>task.row.id===row.id&&task.mode==='live'&&cellKey(task.group[0])===key
  const first=pending.findIndex(task=>task.row.id===row.id&&task.mode==='live')
  if(first<0)return
  const selected=pending.filter(matches)
  if(!selected.length)return
  pending=pending.filter(task=>!matches(task))
  pending.splice(first,0,...selected)
 }
 function queueAlternatives(row,trip,nearby){
  if(!row||row.stopped||row.controller.signal.aborted)return 0
  const extras=alternativesFor(trip,nearby)
  if(!extras.length)return 0
  const key=cellKey(trip)
  // When other providers already show a nonstop, compare that airport
  // first. Keep the guide's order for ties and still check every pair.
  if(googleFilters(row.draft).nonstop){
   const direct=new Set()
   for(const q of row.items[key]?.live?.quotes||[]){
    const leg=q.legs?.[0]
    if(leg&&q.legs.every(l=>l.stops===0))direct.add(leg.from+leg.to)
   }
   const known=p=>Number(direct.has(p.origin+p.destination))
   extras.sort((a,b)=>known(b)-known(a))
  }
  // Only follow server-approved airport pairs. The API independently
  // verifies each requested pair against the same provider list.
  for(const alternative of extras)pending.push({row,mode:'live',group:[trip],alternative})
  if(row.focused===key)prioritize(row,key)
  replace(row,{busy:true,total:row.total+extras.length})
  return extras.length
 }

 // A single public Google check follows the traveller's explicit choice.
 // Never fetch a page just because a newly returned fare became cheapest.
 // This uses the same two workers, but never waits for Wego's next window.
 function focus(plan,key){
  const row=rows.find(r=>r.key===plan.key)
  if(!row||row.stopped||plan.cells.length<2)return
  const trip=plan.cells.find(t=>cellKey(t)===key)
  if(!trip)return
  prioritize(row,key)
  if(row.focused!==key)replace(row,{focused:key})
  if(!row.focusGoogle||row.googleChecking.includes(key))return
  if(row.channels.sites.includes('google')&&row.checking.includes(key))return
  row.googleController?.abort()
  pending=pending.filter(task=>task.row.id!==row.id||task.mode!=='google')
  if(row.items[key]?.live?.googleChecked){
   if(row.googleChecking.length)replace(row,{googleChecking:[],googleController:null})
   return
  }
  const controller=new AbortController()
  pending.unshift({row:{id:row.id,controller,wego:false},mode:'google',group:[trip]})
  replace(row,{googleChecking:[key],googleController:controller})
  pump()
 }

 // A slow or blocked site must never hold back prices from another. Publish
 // each provider as it finishes, still respecting cancellation and job ownership.
 async function prices(row,trip,current,signal){
  const key=cellKey(trip), {partners,sites,cursor}=row.channels
  const near=trip.nearOrigin||trip.nearDestination
  const responses=new Map()
  let serviceError
  const request=async id=>{
   const partner=id==='partners'
   const body={...trip,...(row.scan&&{scan:true}),...(!partner&&{provider:id}),
    ...(id==='google'&&googleFilters(row.draft)),...(cursor&&{cursor})}
   let data
   try{
    data=await send(partner?'/api/flights':'/api/flights/public',body,signal)
   }catch(e){
    if(signal.aborted||!current())return
    if(id==='wego'&&near&&stopsScan(e)&&!timedOut(e)&&e.status!==429)serviceError=e
    data={sources:(partner?partners:[id]).map(site=>({id:site,name:site,status:'error',note:e.message})),quotes:[],status:e.status}
   }
   if(signal.aborted||!current())return
   responses.set(id,data)
   const offers=(data.quotes||[]).filter(v=>validOffer(v,trip))
   const wego=id==='wego',google=id==='google',seller=row.channels.seller
   // Read after awaiting to keep independently arriving providers, including
   // the selected-day Google worker, without overwriting primary seller links.
   const items=current().items,prior=items[key]?.live
   const sources=mergeSources(prior?.sources,data.sources)
   const track=wego&&!cursor&&(trip.nearOrigin||trip.nearDestination)
   const nearby=track?airportProgress(trip,prior?.nearby,data.nearby,trip,data):
    google&&data.nearby?airportProgress(trip,prior?.nearby,data.nearby):prior?.nearby
   const live={...prior,sources,quotes:mergeQuotes(prior?.quotes,offers),
    checkedSellers:[...new Set([...(prior?.checkedSellers||[]),...(seller&&offers.length?[seller]:[])])],
    ...(nearby&&{nearby}),
    ...(google&&{googleChecked:true,googleSearchUrl:data.searchUrl||sources.find(s=>s.id==='google')?.searchUrl}),
    ...(wego&&{
     sellerNote:seller ? offers.length+' '+(offers.length===1?'price':'prices')+' from '+seller : '',
     sellers:data.sellers||prior?.sellers,
     cursor:seller?prior?.cursor:data.cursor,
     sellerCursor:seller?data.cursor:prior?.sellerCursor,
     seller:seller||prior?.seller,searchUrl:prior?.searchUrl||data.searchUrl,
     totalCandidates:prior?.totalCandidates||data.totalCandidates
    })
   }
   replace(row,{items:{...items,[key]:{...items[key],live}}})
  }
  if(!row.channels.batch)await Promise.all([...(partners.length?['partners']:[]),...sites].map(request))
  if(signal.aborted||!current())return
  if(serviceError)throw serviceError
  const snapshot=()=>current().items[key].live
  const result=responses.get('wego')
  let wegoWaitMs=Math.max(responses.get('partners')?.wegoWaitMs||0,result?.wegoWaitMs||0)||undefined
  const issue=wegoSource(result)
  // Only the public Wego client returns a wait after an actual throttle.
  // The signed-in connection may instead preannounce a future quota window.
  const pause=throttled(result)||!near&&timedOut({status:result?.status,message:issue?.note})
  const expand=result&&near&&!cursor&&!row.channels.batch&&!pause
  const extras=expand?queueAlternatives(current(),trip,snapshot().nearby):0
  if(expand&&!extras&&row.scan&&row.focusGoogle&&!snapshot().googleChecked&&
     (!result.nearby||snapshot().nearby.failedPairs.length)){
   // The independent Google worker can still deliver the server's airport
   // list after the primary Wego request failed before returning its list.
   replace(row,{awaitingGuide:[...(current().awaitingGuide||[]),key]})
  }
  // A public Wego results page generally contains only the cheapest seller
  // on each flight. Expand two other sellers automatically on a single
  // date. Checking all the others is an explicit, cancellable action.
  if(!cursor&&!row.scan&&!extras&&sites.includes('wego')&&!wegoWaitMs&&!pause){
   const base=snapshot()
   const known=new Set(base.quotes.filter(v=>v.provider==='Wego').map(v=>v.seller))
   const remaining=(base.sellers||[]).filter(s=>!base.checkedSellers?.includes(s.name))
   const queue=row.channels.batch?remaining:remaining.filter(s=>!known.has(s.name)).slice(0,2)
   let missed=0
   for(const [i,seller] of queue.entries()){
    if(signal.aborted||!current())return
    replace(row,{broker: {index:i+1,count:queue.length,name:seller.name}})
    let data
    try{
     data=await send('/api/flights/public',{...trip,provider:'wego',cursor:seller.cursor},signal)
    }catch{missed+=queue.length-i;break}
    if(signal.aborted||!current())return
    const status=data.sources?.find(s=>s.id==='wego')?.status
    if(data.wegoWaitMs||status==='unavailable'){
     missed+=queue.length-i;wegoWaitMs=data.wegoWaitMs;break
    }
    if(status==='error'){
     missed++
     if(missed>=2){missed+=queue.length-i-1;break}
     continue
    }
    const extra=(data.quotes||[]).filter(v=>v.sourceType==='public'&&v.provider==='Wego'&&v.seller===seller.name&&validOffer(v,trip))
    const previous=snapshot()
    const update={...previous,quotes:mergeQuotes(previous.quotes,extra),checkedSellers:[...previous.checkedSellers,seller.name]}
    const items=current().items
    replace(row,{items:{...items,[key]:{...items[key],live:update}}})
   }
   if(signal.aborted||!current())return
   const items=current().items
   const sellerNote=missed?'Some Wego sellers were unavailable. Refresh fares to check again.':row.channels.batch?'Checked each available Wego seller. More results may be available on later pages.':''
   replace(row,{broker:null,items:{...items,[key]:{...items[key],live:{...snapshot(),sellerNote}}}})
  }
  return {...snapshot(),wegoWaitMs,pause}
 }

 async function worker({row,group,mode,alternative}){
  const {signal}=row.controller
  const current=()=>rows.find(r=>r.id===row.id)
  const keys=group.map(cellKey)
  if(signal.aborted||!current())return
  const google=mode==='google'
  if(!google)replace(row,{waitUntil:0,checking:[...current().checking,...keys]})
  const web=mode==='web'
  // Free the worker immediately even if a transport delays its abort reply.
  let release
  const stopped=new Promise(resolve=>{release=()=>resolve(null)})
  signal.addEventListener('abort',release,{once:true})
  try{
   if(google){
    const [trip]=group,[key]=keys
    let data
    try{
     const body={...trip,provider:'google',...googleFilters(current().draft)}
     data=await Promise.race([send('/api/flights/public',body,signal),stopped])
    }catch(e){
     data={sources:[{id:'google',name:'Google Flights',status:'error',note:e.message}]}
    }
    if(signal.aborted||!current())return
    const source=data.sources?.find(s=>s.id==='google')||{id:'google',name:'Google Flights',status:'empty'}
    const fresh=(data.quotes||[]).filter(v=>v.sourceType==='public'&&['Google','Google Flights'].includes(v.provider)&&validOffer(v,trip))
    const {items,awaitingGuide}=current(),prior=items[key]?.live
    const live={...prior,quotes:mergeQuotes(prior?.quotes,fresh),googleChecked:true,
     googleSearchUrl:data.searchUrl||source.searchUrl,
     ...(data.nearby&&{nearby:airportProgress(trip,prior?.nearby,data.nearby)}),
     sources:mergeSources(prior?.sources,[source])}
    replace(row,{items:{...items,[key]:{...items[key],live}},
     ...(source.status==='unavailable'&&{focusGoogle:false})})
    if(awaitingGuide?.includes(key))queueAlternatives(current(),trip,live.nearby)
    return
   }
   const path=web?'/api/flights/research':'/api/flights'
   const exact=web&&group.map(({nearOrigin,nearDestination,...trip})=>trip)
   const body=web?(group.length===1?exact[0]:{trips:exact}):{...group[0],...(row.scan&&{scan:true})}
   const result=alternative?send('/api/flights/public',{...body,provider:'wego',alternative},signal):
    !web&&row.channels?prices(row,group[0],current,signal):send(path,body,signal)
   const data=await Promise.race([result,stopped])
   if(signal.aborted||!current())return
   if(row.wego&&Number.isFinite(data.wegoWaitMs)){
    wegoNext=Math.max(wegoNext,Date.now()+Math.min(86400000,Math.max(0,data.wegoWaitMs))+150)
   }
   const items={...current().items}
   for(const trip of group){
    const key=cellKey(trip)
    const quotes=(data.quotes||[]).filter(v=>validOffer(v,trip))
    if(alternative){
     const prior=items[key].live
     const extra=quotes.filter(v=>v.provider==='Wego'&&v.sourceType==='public'&&
      v.legs[0].from===alternative.origin&&v.legs[0].to===alternative.destination)
     const live={...prior,quotes:mergeQuotes(prior.quotes,extra),
      nearby:airportProgress(trip,prior.nearby,null,alternative,data)}
     if(extra.length)live.sources=mergeSources(prior.sources,[{id:'wego',name:'Wego',kind:'flight',status:'ok'}])
     items[key]={...items[key],live}
    }else if(web||!row.channels)items[key]={...items[key],error:'',[mode]:{quotes,sources:web?[]:data.sources||[]}}
   }
   const sources=web?[...new Map([...current().sources,...(data.sources||[])].map(v=>[v.url,v])).values()]:current().sources
   const listings=web?[...new Map([...(current().listings||[]),...(data.listings||[])].map(v=>[
    JSON.stringify([v.provider,v.scope,v.airline,v.flightNumber,v.departure,v.amount,v.currency,v.start,v.end]),v
   ])).values()]:current().listings
   replace(row,{items,sources,listings})
   const connected=(data.sources||[]).filter(s=>s.status!=='unconfigured')
   if(data.pause||alternative&&throttled(data)){
    replace(row,{error:'Wego paused further checks. Prices already found are still available.'})
    cancel(row.id,true)
   }else if(!web&&connected.length&&connected.every(s=>s.status==='error'||s.status==='unavailable')&&
     connected.every(s=>/rate limit|too many|pause/i.test(s.note||''))){
    replace(row,{error:'Suppliers paused further checks. Try again later.'})
    cancel(row.id,true)
   }
  }catch(e){
   if(signal.aborted||!current())return
   const items={...current().items}
   if(alternative){
    const [key]=keys,prior=items[key].live
    const live={...prior,nearby:airportProgress(group[0],prior.nearby,null,alternative)}
    items[key]={...items[key],live}
    if(timedOut(e)){
     replace(row,{items})
     return
    }
   }
   for(const key of keys)items[key]={...items[key],error:e.message}
   replace(row,{items,error:e.message})
   if(stopsScan(e))cancel(row.id,true)
  }finally{
   signal.removeEventListener('abort',release)
   if(google&&!signal.aborted&&current())replace(row,{googleChecking:[],googleController:null})
   if(!google&&!signal.aborted&&current()){
    const completed=current().completed+group.length
    replace(row,{completed,busy:completed<current().total,checking:current().checking.filter(k=>!keys.includes(k))})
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
 function start(draft,plan,mode,only=null,withWego=false,channels=null){
  if(plan.error||!plan.cells.length)return
  const old=rows.find(r=>r.key===plan.key)
  if(old?.busy)return
  const cells=only?plan.cells.filter(t=>cellKey(t)===only):plan.cells
  if(!cells.length)return
  old?.googleController?.abort()
  if(old)pending=pending.filter(task=>task.row.id!==old.id)
  if(channels&&cells.length>1)channels={...channels,sites:channels.sites.filter(id=>id!=='google')}
  const items={...old?.items}
  for(const trip of cells){
   const key=cellKey(trip)
   items[key]={...items[key],error:''}
   if(!channels?.cursor&&!channels?.batch)delete items[key][mode]
  }
  // Meter signed-in Wego requests, and run public-only date grids serially.
  // Other sources can still start while a separate public search finishes.
  const near=cells[0].nearOrigin||cells[0].nearDestination
  const meter=withWego||channels?.sites.includes('wego')&&(near||!channels.partners.length&&cells.length>1)
  const focusGoogle=mode==='live'&&!!channels&&plan.cells.length>1&&draft.tripType!=='multi'&&
   (channels.cursor||channels.batch?old?.focusGoogle:near||!channels.partners.includes('google'))
  const row={key:plan.key,channels,wego:!!meter&&mode==='live'&&draft.tripType!=='multi',
    scan:cells.length>1,focusGoogle,googleChecking:[],
    id:Symbol(),controller:new AbortController(),draft,items,mode,busy:true,checking:[],
    total:cells.length,completed:0,listings:mode==='web'?[]:old?.listings||[],sources:mode==='web'?[]:old?.sources||[]}
  const other=rows.filter(r=>r!==old)
  // Keep recent results for comparison, and never evict outstanding work.
  const size=mode==='web'?49:1
  for(let i=0;i<cells.length;i+=size)pending.push({row,mode,group:cells.slice(i,i+size)})
  publish([row,...other])
  if(mode==='live'&&channels&&cells.length>1){
   const anchor=cells.find(t=>cellKey(t)===draft.pinned)||
    cells.find(t=>t.start===draft.start&&(!t.end||t.end===draft.end))||cells[0]
   focus(plan,cellKey(anchor))
  }
  pump()
 }
 return {focus,snapshot:()=>rows,subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)},clear,cancel,start}
}
