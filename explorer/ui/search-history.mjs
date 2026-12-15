// This is a short record of the model's suggestions. Never persist traveller
// details, personal notes, hotels, saved trips or passport data here.
import {read, save} from './planner.mjs'
import {resolveCountry} from './countries.mjs'
const WEEK = 7*86400000
const key = id => 'suggestions.'+(id||'local')
export function previousPicks(storage,id,now=Date.now()){
 const entries=read(storage,key(id),[])
 if(!Array.isArray(entries))return []
 return entries.filter(d=>d && /^[A-Z]{3}$/.test(d.id)&&typeof d.country==='string'&&d.country.length>0&&d.country.length<=80&&Number.isFinite(d.time)&&d.time>now-WEEK&&d.time<=now).slice(0,24)
}
export function rememberPicks(storage,id,results,now=Date.now()){
 const next=results.map(({id,country})=>({id,country,time:now}))
 const seen=new Map()
 for(const d of [...next,...previousPicks(storage,id,now)]){
  const name=resolveCountry(d.country)?.code||d.country.toLowerCase()
  if(!seen.has(name))seen.set(name,d)
 }
 const entries=[...seen.values()].slice(0,24)
 save(storage,key(id),entries)
 return entries
}
export function forgetPicks(storage,id){save(storage,key(id),[])}
// Personal context always comes from current profile consent, even when a
// previously bookmarked trip is reopened. Do not store it inside bookmarks.
export function withoutContext(query){
 const {personalContext,usePersonalContext,...trip}=query
 return trip
}
export function restoreSaved(query,profile){
 return {...withoutContext(query),usePersonalContext:!!profile.usePersonalContext,personalContext:profile.personalContext||''}
}
