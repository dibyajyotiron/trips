import { storage } from './storage.mjs'
import { providerLinks } from '../provider-links.mjs'
import { marketFor, originMarket, validMarket } from '../markets.mjs'
export const read=(where,k,def)=>{try{return JSON.parse(where.getItem('trips.v3.'+k))??def}catch{return def}}
export const save=(where,k,value)=>{try{where.setItem('trips.v3.'+k,JSON.stringify(value));return true}catch{return false}}
export const today=()=>{const n=new Date();return new Date(+n-n.getTimezoneOffset()*60000).toISOString().slice(0,10)}
export const shift=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10)
export const nights=q=>(Date.parse(q.end)-Date.parse(q.start))/86400000
export const dateLabel=d=>new Date(d+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'})
export const range=q=>dateLabel(q.start)+(q.start.slice(0,4)===q.end.slice(0,4)?'':' '+q.start.slice(0,4))+' – '+dateLabel(q.end)+' '+q.end.slice(0,4)
export const fields={flight:'Return flights',hotel:'Hotel stay',transfer:'Airport transfers',transit:'Local transport',visa:'Visa fees',food:'Food'}
// Keep the choice separate from the country actually sent to suppliers.
// A manual choice can match the departure country and still be pinned.
export function marketPatch(origin,marketOverride=''){
 const pinned=validMarket(marketOverride)?marketOverride:''
 return {market:pinned||originMarket(origin),marketOverride:pinned}
}
export const defaults=()=>({origin:'CCU',originName:'Kolkata',adults:2,flex:3,start:shift(today(),35),end:shift(today(),42),currency:'AED',...marketPatch('CCU'),budget:'',
  passport:'',residence:'',style:'Comfort',pace:'Balanced',weather:'Any',interests:[],avoid:'',
  notes:'',personalContext:'',usePersonalContext:false})
// An earlier version included trip notes in saved preferences.
export function restoreProfile(a){
 const id=a?.activeId||'local'
 const base=defaults(), prefs=read(storage,'prefs.'+id,{})
 delete prefs.notes
 const draft=storage.drafts.get(id)||{}
 // Older preferences saved India even when nobody chose a market. Derive
 // fresh requests from the departure airport. Bookmarked quotes retain
 // their own original market and never pass through this migration.
 const profile={...base,...prefs,...draft}
 return {...profile,...marketPatch(profile.origin,profile.marketOverride),personalContext:prefs.personalContext||'',usePersonalContext:prefs.usePersonalContext===true}
}
export function validate(q){
 if(!/^[A-Z]{3}$/.test(q.origin))return 'Pick a departure airport.'
 if(!q.start||q.start<today()||!q.end||!Number.isInteger(nights(q))||nights(q)<1||nights(q)>366)return 'Choose future dates between 1 and 366 nights apart.'
 if(!Number.isInteger(q.flex)||q.flex<0||q.flex>365)return 'Flexibility can be 0 to 365 days.'
 if(!Number.isFinite(+q.budget)||+q.budget<0||+q.budget>1e9)return 'Enter a valid budget for the whole group.'
 if(/\p{N}/u.test(q.passport+q.residence))return 'Use country names only. Omit document numbers.'
}
export const keyFor=(d,q)=>[q.origin,d.id,d.start,d.end,q.adults,q.currency,marketFor(q),d.name].join('|')
export const money=(v,q)=>new Intl.NumberFormat(q.currency==='INR'?'en-IN':'en-GB',{style:'currency',currency:q.currency,currencyDisplay:'narrowSymbol',maximumFractionDigits:2,minimumFractionDigits:0}).format(v)
export const detail=(d,q)=>({origin:q.origin,market:marketFor(q),originCity:q.originName||undefined,destination:d.id,city:d.name,country:d.country,start:d.start,end:d.end,adults:q.adults,rooms:Math.ceil(q.adults/2),currency:q.currency,lat:d.lat,lng:d.lng,
 ...(d.route?.bases?.length>1?{multiStop:true}:{}),
 ...(d.route?.returnAirport&&d.route.returnAirport!==d.id?{returnAirport:d.route.returnAirport}:{})})
export function links(d,q){
 const trip=detail(d,q)
 const searches=providerLinks(trip)
 if(!trip.multiStop)return searches
 const hotels=d.route.bases.flatMap(({name:city,start,end})=>{
  const stay={...trip,city,start,end,multiStop:false,returnAirport:undefined}
  return providerLinks(stay).filter(r=>r.kind==='hotel').map(r=>({...r,city,start,end}))
 })
 return [...searches.filter(r=>r.kind==='flight'),...hotels]
}

// Only comparable group totals can be used for the headline price. A provider
// may also return outbound choices and incomplete fares for a user to inspect.
function matches(v,d,q){
 if(!v||v.subtotal||v.partial||!Number.isFinite(v.total)||v.total<=0||
    v.currency!==q.currency||v.start!==d.start||v.end!==d.end||v.adults!==q.adults||
    v.origin!==q.origin||v.destination!==d.id||(v.market&&v.market!==marketFor(q)))return false
 if(v.expiresAt!=null){
  const until=typeof v.expiresAt==='number'?v.expiresAt:Date.parse(v.expiresAt)
  if(!Number.isFinite(until)||until<=Date.now())return false
 }
 return true
}

export function matchesFlightSearch(v,d,q){
 return v?.kind==='flight'&&matches(v,d,q)&&!v.oneWay&&v.roundTrip!==false&&
   (!d.route?.returnAirport||d.route.returnAirport===d.id)
}

export function eligibleFlightQuote(v,d,q){
 if(!matchesFlightSearch(v,d,q))return false
 // Providers with segments must agree on both directions and local dates.
 // A validated, sourced return total may legitimately omit the timetable.
 if(v.legs==null)return v.sourceType==='web'
 if(!Array.isArray(v.legs)||v.legs.length!==2)return false
 return v.legs.every((leg,i)=>leg&&leg.from===(i?d.id:q.origin)&&leg.to===(i?q.origin:d.id)&&
   (typeof leg.departure==='string'&&leg.departure.slice(0,10)===(i?d.end:d.start)))
}

export function eligibleHotelQuote(v,d,q){
 return v?.kind==='hotel'&&matches(v,d,q)&&!(d.route?.bases?.length>1)&&
  v.rooms===Math.ceil(q.adults/2)&&(v.nights==null||v.nights===nights(d))
}

function bestQuote(key,d,q){
 const eligible=key==='flight'?eligibleFlightQuote:key==='hotel'?eligibleHotelQuote:null
 if(!eligible)return
 const quotes=(d.quotes||[]).filter(v=>eligible(v,d,q))
 const supplier=quotes.filter(v=>v.sourceType==='supplier')
 return (supplier.length?supplier:quotes).sort((a,b)=>a.total-b.total)[0]
}
export function unitFor(key,d,q){
 const days=nights(d)+1
 return {
  flight:['Per adult, return',q.adults],
  hotel:['Per room, per night',Math.ceil(q.adults/2)*nights(d)],
  transfer:['Group, one way',2],
  visa:['Per adult',q.adults],
  intercity:['Per adult, all legs',q.adults],
  transit:['Per adult, per day',days*q.adults],
  food:['Per adult, per day',days*q.adults]
 }[key]
}
export function costs(d,q){
 const multi=d.route?.bases?.length>1
 const categories=multi?{...fields,intercity:'Between cities'}:fields
 const rows=Object.entries(categories).map(([key,title])=>{
   const typed=d.entered?.[key]
   const quote=bestQuote(key,d,q)
   const estimate=d.costs?.[key]
   const source=quote||(Number.isFinite(estimate?.total)&&estimate.total>=0&&
    (!estimate.currency||estimate.currency===q.currency)?estimate:undefined)
   const manual=typed!=null&&typed!==''&&Number.isFinite(+typed)&&+typed>=0
   const factor=d.perUnit?.[key]?unitFor(key,d,q)[1]:1
   const total=manual?Math.round(+typed*factor*100)/100:source?.total
   return {key,title,total,manual,factor,estimate:!manual&&(!!source?.estimated||source?.sourceType==='web'),source:manual?null:source}
 })
 const known=rows.filter(r=>Number.isFinite(r.total))
 const complete=known.length===rows.length
 const total=known.reduce((n,r)=>n+r.total,0)
 const partial=known.length>0&&!complete
 return {rows,total,complete,partial,count:known.length,amount:known.length?money(total,q):d.note||d.partnerTime||d.researchedAt||d.why?'No verified total':'Awaiting prices',
  caption:complete?(rows.some(r=>r.estimate)?'Estimated trip total':'Trip total'):partial?'Partial total · '+known.length+' of '+rows.length:'Whole group',
  pins:known.length?(partial?'Partial · ':rows.some(r=>r.estimate)?'Est. · ':'')+money(total,q):d.id}
}
// Include only fields shown in the copy preview. Do not include profile
// details, brief, free-form notes, visa text or provider links.
export function tripText(d,q){
 const c=costs(d,q)
 return [d.name+', '+d.country,q.origin+' – '+d.id+(d.route?.returnAirport&&d.route.returnAirport!==d.id?' / '+d.route.returnAirport+' – '+q.origin:'')+' • '+range(d)+' • '+q.adults+(q.adults===1?' adult':' adults'),c.caption+' • '+c.amount,
  ...c.rows.map(r=>r.title+' — '+(r.total==null?'Unknown':money(r.total,q))+(r.manual?' (entered)':r.estimate?' (estimate)':'')),
  ...(d.route?.bases||[]).map(base=>base.name+' · '+range(base)+' · '+base.nights+' nights'),
  ...(d.days||[]).flatMap(v=>['',v.date+(v.end&&v.end!==v.date?' – '+v.end:''),v.title,...(v.activities||[]),...(v.places||[])])
 ].join('\n')
}
export const planUsageURL='https://chatgpt.com/settings/usage'
function retryHint(message,retry){
 if(!Number.isSafeInteger(retry)||retry<1||/(?:try again|retry|resets?) (?:in|after|at|on|today|tomorrow)/i.test(message))return ''
 if(retry<60)return ' Try again in '+retry+(retry===1?' second.':' seconds.')
 const now=new Date(),target=new Date(now.getTime()+retry*1000)
 if(!Number.isFinite(target.getTime()))return ''
 const day=target.toDateString()===now.toDateString()?'today':target.toLocaleDateString([],{day:'numeric',month:'short'})
 return ' Try again '+day+' at '+target.toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'})+'.'
}
export async function api(path,body,signal){
 const method=body===undefined?'GET':'POST',form=body instanceof URLSearchParams
 let res
 try{
  res=await fetch(path,{method,signal,credentials:'same-origin',cache:'no-store',...(method==='POST'&&{headers:{'Content-Type':form?'application/x-www-form-urlencoded':'application/json'},body:form?body:JSON.stringify(body)})})
 }catch(e){if(e.name==='AbortError')throw e;throw Error('The local service is unavailable. Reopen Trips to reconnect.')}
 const data=await res.json().catch(()=>null)
 if(!res.ok||!data){
  const message=typeof data?.error==='string'?data.error:data?.error?.message||'Trips could not complete this request.'
  const retry=Number(res.headers.get('retry-after'))
  throw Object.assign(Error(message+retryHint(message,retry)),{status:res.status})
 }
 return data
}
export function authorize(auth,account,done,bad,stillCurrent=()=>true,tab=null){
 const form=new URLSearchParams()
 if(account)form.set('account',account)
 if(auth.signedIn&&!auth.planEnabled)form.set('consent','yes')
 if(auth.desktop){
  api('/auth/login',form).then(({authorizeURL})=>{
   if(!stillCurrent()){tab?.close();return}
   const url=new URL(authorizeURL)
   if(url.origin!=='https://auth.openai.com'||url.pathname!=='/api/accounts/authorize')throw Error('Unexpected sign-in address.')
   if(tab)tab.location.replace(url.href)
   else location.assign(url.href)
   done()
  }).catch(e=>{tab?.close();if(stillCurrent())bad(e)})
 }else{
  if(!tab)throw Error('Allow a sign-in window and try again.')
  const doc=tab.document,f=doc.createElement('form')
  f.action=new URL('/auth/login',location.origin).href;f.method='post'
  for(const [name,value] of form){const input=doc.createElement('input');input.type='hidden';input.name=name;input.value=value;f.append(input)}
  doc.body.append(f);f.submit();done()
 }
}
export const authErrors={
 cancelled:'Sign-in cancelled. Your dates are still here.',
 account:'Choose the ChatGPT account you used before or add a different account.',
 expired:'The sign-in window expired. Please sign in again.',
 storage:'Trips could not save the registration. Check your Application Support folder permissions.',
 verification:'Trips could not verify this sign-in. Check the Mac clock and try again.',
 network:'The server could not reach OpenAI. Check your connection and try again.',
 identity:'You signed in, but plan usage is off. Allow access with an eligible account to research trips.',
 failed:'Sign-in failed. Please sign in again.'
}
