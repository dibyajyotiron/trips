import {keyFor,range,shift,nights,today} from './planner.mjs'

// Deliberately use the same fields in the review and the signed-in request.
// Destination and booking services never receive these free-form fields.
export function researchBody(query,mode,d,area,separate=false,discovery={}){
 const {origin,originName,adults,currency,market,style,pace,interests,avoid,weather,passport,residence,notes,start,end,flex,timing,budget}=query
 const body={origin,originName,adults,currency,market,style,pace,interests,avoid,weather,passport,residence,notes,start,end,flex,budget:+budget,mode}
 if(query.usePersonalContext===true && query.personalContext?.trim()){
  body.usePersonalContext=true
  body.personalContext=query.personalContext.trim().slice(0,1500)
 }
 if(mode==='discover'&&discovery.recent?.length){
  body.recentDestinations=discovery.recent.slice(0,24).map(({id,country})=>({id,country}))
  body.alternatives=!!discovery.alternatives
 }
 if(mode==='prices'||mode==='itinerary'||mode==='entry'){
  const {id,name,country,lat,lng}=d
  return {...body,destination:{id,name,country,lat,lng},start:d.start,end:d.end,flex:0,...(mode==='prices'&&separate?{partnerCheck:'separate'}:{})}
 }
 return {...body,...(mode==='country'?{country:area}:{}),...(timing?{timing}:{})}
}
export function review(q,recent=[]){
 const from=q.timing?.firstDeparture||[shift(q.start,-q.flex),today()].sort().at(-1)
 const until=q.timing?.lastDeparture||shift(q.start,q.flex)
 const dates=from===until?'Depart '+from:'Depart between '+range({start:from,end:until})
 const party=q.adults+(q.adults===1?' adult':' adults')
 return [
  'Find destinations from '+(q.originName||q.origin)+' ('+q.origin+') for '+party+'. '+dates+' and stay '+nights(q)+' nights.',
  'Compare round-trip fares and '+Math.ceil(q.adults/2)+' '+q.style.toLowerCase()+' hotel room'+(q.adults>2?'s':'')+', including taxes. Count airport transfers, local journeys, food and entry fees.'+(+q.budget?' The whole group has '+q.currency+' '+q.budget+' to spend.':' Show costs in '+q.currency+'.'),
  [q.interests.length?'Prioritise '+q.interests.join(', ')+'.':'',q.pace+' pace.',q.weather!=='Any'?q.weather+' weather.':'',q.notes,q.avoid?'Avoid '+q.avoid+'.':''].filter(Boolean).join(' '),
  q.passport&&q.residence?'Check entry for a passport from '+q.passport+' and residence in '+q.residence+'.':'Leave entry eligibility open until both passport and residence are supplied.',
  ...(bodyContext(q)?['Personal context · '+bodyContext(q)]:[]),
  ...(recent.length?['Prefer countries beyond these recent suggestions · '+recent.map(r=>r.country).join(', ')]:[]),
  'Explain the journey from '+q.origin+', compare the weather and drawbacks, and plan activities from arrival to departure. Cite sources and label estimates.'
 ]
}
function bodyContext(q){return q.usePersonalContext===true?q.personalContext?.trim()?.slice(0,1500):''}
export function combineTrip(d,res,type){
 if(type==='supplier')return {...d,quotes:[...(d.quotes||[]).filter(r=>r.sourceType!=='supplier'),...(res.quotes||[])],sourcesStatus:res.sources,links:res.links,partnerTime:Date.now()}
 const sources=[...new Map([...(d.sources||[]),...(res.sources||[])].map(s=>[s.url,s])).values()]
 if(type==='entry'){
  const costs={...d.costs}
  if(res.costs?.visa)costs.visa=res.costs.visa
  else delete costs.visa
  return {...d,visa:res.visa,visaUrl:res.visaUrl,entryStatus:res.entryStatus,visaFee:res.visaFee,costs,sources,entryCheckedAt:Date.now()}
 }
 if(type==='itinerary')return {...d,days:res.days,planKind:'itinerary',planNote:res.note,sources}
 const fresh=res.quotes||[]
 const partners=fresh.some(v=>v.sourceType==='supplier')?[]:(d.quotes||[]).filter(v=>v.sourceType==='supplier')
 const next={...d,...res,quotes:[...partners,...fresh],sources,researchedAt:Date.now()}
 // A shorter price refresh must not silently replace a full detailed plan.
 if(d.planKind==='itinerary'&&d.days?.length&&res.planKind==='outline'){
  Object.assign(next,{days:d.days,planNote:d.planNote,planKind:d.planKind})
 }
 for(const k of ['why','tradeoff','sights','weather','transfers'])if(!next[k]?.length&&d[k])next[k]=d[k]
 return next
}
export function jobKey(d,q){
 return JSON.stringify([keyFor(d,q),q.passport,q.residence,q.style,q.pace,q.weather,q.interests,q.avoid,q.notes,q.budget,bodyContext(q)])
}
