import {cellKey,offersFor} from './fare-search.mjs'
import {groupFlights,selectFlights,siteName} from './provider-board.mjs'

export const activeFilters=f=>Object.entries(f||{}).filter(([,v])=>Array.isArray(v)?v.length:v!==''&&v!=null&&v!==false).length
const includes=(a,v)=>!a?.length||a.includes(v)
const hasBag=v=>typeof v==='string'&&/\b(?:included|free|[1-9]\d*\s*(?:kg|kgs|lb|lbs|bag|bags|piece|pieces|pc|pcs))\b/i.test(v)&&!/(?:no|not|extra|fee|exclud|purchase|additional|fee applies)/i.test(v)
const time=(t,start,end)=>{
 if(!start&&!end)return true
 const hhmm=t?.slice(11,16)
 if(!hhmm)return false
 return start&&end&&start>end?hhmm>=start||hhmm<=end:(!start||hhmm>=start)&&(!end||hhmm<=end)
}

export function stopCount(group){
 return group.legs.length?Math.max(...group.legs.map(l=>Number.isInteger(l.stops)?Math.min(2,l.stops):Infinity)):Infinity
}
function matches(group,f){
 const first=group.legs[0]
 if(!first)return !activeFilters(f)
 if(!includes(f.stops,stopCount(group))||!includes(f.from,first.from)||!includes(f.to,first.to))return false
 if(f.airlines?.length&&!group.carriers.some(v=>f.airlines.includes(v)))return false
 if(f.via?.length&&!group.legs.some(l=>l.via?.some(v=>f.via.includes(v))))return false
 if(!time(first.departure,f.departFrom,f.departTo)||!time(first.arrival,f.arriveFrom,f.arriveTo))return false
 const back=group.legs[1]
 if(back&&(!time(back.departure,f.backFrom,f.backTo)||!time(back.arrival,f.landFrom,f.landTo)))return false
 return group.legs.every((l,i)=>{
  if(f.duration&&!(Number.isFinite(l.minutes)&&l.minutes<=Number(f.duration)))return false
  if(!f.minLayover&&!f.maxLayover||l.stops===0)return true
  // Missing connection times are not a zero minute layover.
  const waits=group.offers.map(q=>q.legs[i]?.layovers).find(v=>v?.length===l.stops&&v.every(w=>Number.isFinite(w.minutes)))
  return !!waits?.length&&waits.every(w=>(!f.minLayover||w.minutes>=Number(f.minLayover))&&(!f.maxLayover||w.minutes<=Number(f.maxLayover)))
 })
}
export function filterGroups(groups,f={},order='price'){
 const accepted=groups.filter(g=>matches(g,f))
 const filtered=(!f.sellers?.length&&!f.sites?.length&&!f.checked&&!f.cabin&&!f.maxPrice)?accepted:
  accepted.flatMap(g=>{
   const offers=g.offers.filter(v=>includes(f.sites,siteName(v))&&includes(f.sellers,v.seller||siteName(v))&&
    (!f.maxPrice||v.total<=Number(f.maxPrice))&&(!f.checked||hasBag(v.baggage?.checked))&&(!f.cabin||hasBag(v.baggage?.cabin)))
   if(!offers.length)return []
   const bySite=new Map()
   for(const v of offers)if(!bySite.has(siteName(v)))bySite.set(siteName(v),v)
   return [{...g,total:offers[0].total,offers,bySite}]
  })
 return selectFlights(filtered.filter(g=>!f.multiple||g.offers.length>1),{order})
}

const cache=new WeakMap()
function inventory(cell,t){
 if(!cell)return {groups:[],previews:[],references:[]}
 const key=JSON.stringify([t.origin,t.destination,t.start,t.end,t.market,t.adults,t.currency,t.tripType,t.secondOrigin,t.secondDestination,t.nearOrigin,t.nearDestination])
 const seen=cache.get(cell)
 if(seen?.key===key&&Date.now()<seen.until)return seen
 const {fares,previews,references}=offersFor(cell,t)
 const groups=groupFlights(fares).map(g=>{
  const l=g.legs[0]
  if(!l||l.from===t.origin&&l.to===t.destination&&!t.nearOrigin&&!t.nearDestination)return g
  const {nearOrigin,nearDestination,...exact}=t
  return {...g,trip:{...exact,origin:l.from,destination:l.to,...(t.tripType==='return'&&{returnAirport:g.legs[1]?.from||l.to})}}
 })
 const until=fares.concat(previews,references).reduce((a,v)=>v.expiresAt?Math.min(a,typeof v.expiresAt==='number'?v.expiresAt:Date.parse(v.expiresAt)):a,Infinity)
 const result={groups,previews,references,key,until}
 cache.set(cell,result)
 return result
}

// The calendar, date winner, source prices and list use one filtered price set.
// A reference with no schedule cannot satisfy a flight-time or stop filter.
export function flightInventory(plan,row,f={}){
 const days=new Map(),prices=new Map()
 let best=null,reference=null,priced=0
 const filtered=activeFilters(f)>0
 for(const t of plan.cells){
  const key=cellKey(t),base=inventory(row?.items[key],t)
  const groups=filterGroups(base.groups,f)
  days.set(key,{...base,shown:groups})
  const offer=groups[0]?.offers[0]||(!filtered&&base.references[0])
  if(!offer)continue
  prices.set(key,offer)
  if(offer.sourceType==='web'){
   if(!reference||offer.total<reference.offer.total)reference={key,offer,t}
  }else{
   priced++
   if(!best||offer.total<best.offer.total)best={key,offer,t}
  }
 }
 return {days,prices,priced,best:best||reference}
}
