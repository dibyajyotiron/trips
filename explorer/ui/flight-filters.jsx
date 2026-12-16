import React from 'react'
import {CaretDown,SlidersHorizontal} from '@phosphor-icons/react'
import {AirlineLogo,SiteLogo} from './brand.jsx'
import {airportFor} from './fare-search.mjs'
import {siteName} from './provider-board.mjs'
import {activeFilters,filterGroups,stopCount} from './flight-filters.mjs'
import {money} from './planner.mjs'
import {duration} from './flight-offers.mjs'

const sorted=items=>[...new Set(items.filter(Boolean))].sort((a,b)=>a.localeCompare(b))
const airportTitle=v=>airportFor(v)?.name?airportFor(v).name+' ('+v+')':v
const stops=['Nonstop','1 stop','2+ stops']

export function Filters({groups,trip,filters:f,update,reset}){
 const allOffers=groups.flatMap(g=>g.offers)
 const airlines=sorted(groups.flatMap(g=>g.carriers)),vendors=sorted(allOffers.map(v=>v.seller||siteName(v)))
 const sites=sorted(allOffers.map(siteName))
 const ports=dir=>sorted([...groups.map(g=>g.legs[0]?.[dir]),...(f[dir]||[])])
 const via=sorted(groups.flatMap(g=>g.legs.flatMap(l=>l.via||[])))
 const durations=[60,90,120,180,240,300,360,480,600,720,900,1080,1440,2160]
 const count=activeFilters(f)
 // Show what each choice would cost with the other filters still applied.
 const current=filterGroups(groups,f)
 function prices(field,values){
  const candidates=f[field]?.length?filterGroups(groups,{...f,[field]:[]}):current
  const lowest=new Map()
  for(const g of candidates)for(const v of values(g))if(!lowest.has(v))lowest.set(v,g.offers[0])
  return v=>lowest.get(v)
 }
 function options(field,items,name=v=>v,logo=null,priceOf=null){
  return items.map(v=>{
   const values=f[field]||[],checked=values.includes(v)
   const price=priceOf?.(v)
   return <label key={v} className="fx-check">
    <input type="checkbox" checked={checked} aria-label={field==='stops'?name(v)+' filter':name(v)} onChange={()=>update({[field]:checked?values.filter(x=>x!==v):[...values,v]})}/>
    {logo?.(v)}<span>{name(v)}</span>{price&&<small>{price.estimated?'≈ ':''}{money(price.total,trip)}</small>}
   </label>
  })
 }
 function timePair(label,field){
  return <div className="fx-field">{label}
   <div className="fx-inputs">{['From','To'].map(key=><input key={key} type="time" aria-label={label+' '+key.toLowerCase()}
    value={f[field+key]||''} onChange={e=>update({[field+key]:e.target.value})}/>)}</div>
  </div>
 }
 function limit(field,label,choices){
  return <label className="fx-field">{label}<select value={f[field]||''} onChange={e=>update({[field]:e.target.value})}>
   <option value="">Any</option>{choices.map(n=><option key={n} value={n}>{duration(n)}</option>)}</select></label>
 }
 function section(label,children,opened=false){
  return <details open={opened||undefined} className="fx-section">
   <summary>{label}<CaretDown aria-hidden/></summary>
   <div>{children}</div>
  </details>
 }
 return <aside className="fx-filter" aria-label="Flight filters">
  <div className="fx-between"><strong><SlidersHorizontal/>Filters{count?' · '+count:''}</strong>
   <button onClick={reset} disabled={!count}>Reset</button></div>
  {section('Stops',<>
   {options('stops',[0,1,2],v=>stops[v],null,prices('stops',g=>[stopCount(g)]))}
   {trip.tripType!=='oneway'&&<small>Most stops in either direction</small>}
  </>,true)}
  {(ports('from').length>1||ports('to').length>1||f.from?.length>0||f.to?.length>0)&&section('Airports',<>
   {['from','to'].map(dir=>(ports(dir).length>1||f[dir]?.length>0)&&<React.Fragment key={dir}>
    <small>{dir==='from'?'Departure':'Arrival'}</small>
    {options(dir,ports(dir),airportTitle,null,prices(dir,g=>[g.legs[0]?.[dir]]))}
   </React.Fragment>)}
  </>,true)}
  {section('Duration & layovers',<>
    {limit('duration','Max. flight time per direction',durations)}
    <div className="fx-inputs">
     {limit('minLayover','Min. layover',[30,45,...durations.slice(0,7)])}
     {limit('maxLayover','Max. layover',[45,...durations.slice(0,13)])}
    </div>
    {!!(f.minLayover||f.maxLayover)&&<small>Connections need published layover times. Nonstops stay visible.</small>}
  </>,true)}
  {section('Departure & arrival',<>
   {timePair('Departure','depart')}{timePair('Arrival','arrive')}
   {trip.tripType!=='oneway'&&<>{timePair('Second departure','back')}{timePair('Second arrival','land')}</>}
   <small>Local airport times</small>
  </>)}
  {!!airlines.length&&section('Airlines',options('airlines',airlines,undefined,v=><AirlineLogo airlines={[v]} size={24}/>,prices('airlines',g=>g.carriers)),true)}
  {section('Baggage',<>
    <label className="fx-check"><input type="checkbox" checked={!!f.cabin} onChange={e=>update({cabin:e.target.checked})}/>Cabin bag included</label>
    <label className="fx-check"><input type="checkbox" checked={!!f.checked} onChange={e=>update({checked:e.target.checked})}/>Checked bag included</label>
    <small>Only fares with a confirmed allowance match.</small>
  </>)}
  {section('Price & providers',<>
    <label className="fx-field">Max. total ({trip.currency})<input type="number" min="1" placeholder="Any price" value={f.maxPrice||''} onChange={e=>update({maxPrice:e.target.value})}/></label>
    {options('sites',sites,undefined,v=><SiteLogo name={v} size={20}/>)}
    <label className="fx-check"><input type="checkbox" checked={!!f.multiple} onChange={e=>update({multiple:e.target.checked})}/>2+ prices</label>
  </>)}
  {!!via.length&&section('Connecting airports',options('via',via,airportTitle))}
  {!!vendors.length&&section('Sellers',options('sellers',vendors))}
 </aside>
}
