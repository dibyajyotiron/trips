import React,{useMemo,useState} from 'react'
import {Check} from '@phosphor-icons/react'
import {dateLabel,money} from './planner.mjs'
import {directions,parseFareRows,reviewedQuote,sites} from './fare-import.mjs'
import './fare-import.css'

const flightLabel = ({from,to,date}) => from+' → '+to+' · '+dateLabel(date)+' '+date.slice(0,4)
const emptyLeg = () => ({airline:'',numbers:'',out:'',arr:'',stops:'',offset:'0'})

function ManualFare({row,routes,change,currency}){
  const edit = (i,patch)=>change({...row,legs:row.legs.map((l,n)=>n===i?{...l,...patch}:l)})
  return <>
    {row.legs.map((l,i)=><fieldset key={i}>
      <legend>{flightLabel(routes[i])}</legend>
      <div className="fi-pair">
        <label>Airline<input maxLength={65} value={l.airline} onChange={e=>edit(i,{airline:e.target.value})}/></label>
        <label>Flight no. <input placeholder="Optional" maxLength={40} value={l.numbers} onChange={e=>edit(i,{numbers:e.target.value})}/></label>
        <label>Departs<input type="time" value={l.out} onChange={e=>edit(i,{out:e.target.value})}/></label>
        <label>Arrives<input type="time" value={l.arr} onChange={e=>edit(i,{arr:e.target.value})}/></label>
        <label>Stops<select value={l.stops} onChange={e=>edit(i,{stops:e.target.value})}>
          <option value="">Unknown</option><option value="0">Nonstop</option>
          {[1,2,3,4].map(n=><option key={n}>{n}</option>)}
        </select></label>
        <label>Arrival day<select value={l.offset} onChange={e=>edit(i,{offset:e.target.value})}>
          <option value="-1">Day before</option><option value="0">Same day</option><option value="1">Next day</option><option value="2">Two days later</option>
        </select></label>
      </div>
    </fieldset>)}
    <div className="fi-pair">
      <label>Seller<input placeholder="Optional" maxLength={65} value={row.seller} onChange={e=>change({...row,seller:e.target.value})}/></label>
      <label>Price in {currency}<input inputMode="decimal" maxLength={15} value={row.amount} onChange={e=>change({...row,amount:e.target.value})}/></label>
    </div>
  </>
}

export function FareImport({trip,links,close,onAdd,initialProvider='skyscanner'}){
  const [provider,site] = useState(initialProvider)
  const [manual,toggle] = useState(false)
  const [basis,setBasis] = useState(trip.adults===1?'group':'')
  const [paste,setPaste] = useState('')
  const [omit,setOmit] = useState([])
  const [confirmed,confirm] = useState(false)
  const routes = directions(trip)
  const [form,setForm] = useState(()=>({legs:routes.map(emptyLeg),seller:'',amount:''}))
  const batch = useMemo(()=>parseFareRows(paste,trip),[paste,trip])
  const rows = manual?[form]:batch.rows
  const party = trip.adults===1?'1 adult':trip.adults+' adults'
  const quotes = rows.map(row=>reviewedQuote(row,trip,provider,basis,links))
  const selected = quotes.filter((_,i)=>!omit.includes(i))
  const ready = selected.length>0 && selected.every(Boolean)
  const change = update=>{confirm(false);setOmit([]);update()}
  const example = Array(routes.length).fill('Airline 09:00–12:30 nonstop').join(' | ')+' | Seller | '+trip.currency+' …'
  return <div className="fare-import">
    <div className="fi-route">
      {routes.map((l,i)=><b key={i}>{flightLabel(l)}</b>)}
      <small>Economy · {party} · {trip.currency} · {trip.market}</small>
    </div>
    <div className="fi-pair">
      <label>Price source<select aria-label="Price source" value={provider} onChange={e=>change(()=>site(e.target.value))}>
        {Object.entries(sites).map(([id,title])=><option key={id} value={id}>{id==='google'?'Google Flights':title}</option>)}
      </select></label>
      <label>Price covers<select aria-label="Price covers" value={basis} onChange={e=>{setBasis(e.target.value);confirm(false)}} disabled={trip.adults===1}>
        <option value="" disabled>Choose…</option><option value="group">{party}</option>
        {trip.adults>1&&<option value="adult">Per adult</option>}
      </select></label>
    </div>
    <div className="tabs">
      <button type="button" aria-pressed={!manual} onClick={()=>change(()=>toggle(false))}>Paste fares</button>
      <button type="button" aria-pressed={manual} onClick={()=>change(()=>toggle(true))}>Enter a fare</button>
    </div>
    {manual?<ManualFare {...{routes,row:form,currency:trip.currency}} change={value=>change(()=>setForm(value))}/>:
      <label>One itinerary per line · {routes.length===1?'include local times':'separate the two flights with |'}
        <textarea rows={3} data-focus maxLength={60000} autoComplete="off" spellCheck={false} value={paste} placeholder={example}
          onChange={e=>change(()=>setPaste(e.target.value))}/>
        <small>Include the stop count to match the same flight across sites.</small>
      </label>}
    {!manual&&batch.skipped>0&&<small role="status" className="fi-alert">
      {batch.skipped} {batch.skipped===1?'entry skipped':'entries skipped'}. Include the airline, both times and one price in {trip.currency}, or enter the fare by hand.
    </small>}
    {!manual&&rows.length>0&&<div className="fi-review" aria-label="Review fares">
      {rows.map((row,i)=><label key={i}>
        <input type="checkbox" checked={!omit.includes(i)} onChange={e=>{
          setOmit(e.target.checked?omit.filter(k=>k!==i):[...omit,i]);confirm(false)
        }}/>
        <span>{row.legs.map((l,n)=><span key={n}>
          <b>{l.airline} {l.numbers}</b> {l.out}–{l.arr}{+l.offset?' +'+l.offset:''}
          {l.stops!==''&&(' · '+(+l.stops===0?'Nonstop':l.stops+(+l.stops===1?' stop':' stops')))}
        </span>)}{row.seller&&<small>{row.seller}</small>}</span>
        <span><b>{money(quotes[i]?.total??row.amount,trip)}</b>
          <small>{quotes[i]?.estimated?'Estimated total':quotes[i]?'Group total':row.basis==='adult'?'Per adult':row.basis==='group'?'Group total':'As entered'}</small>
        </span>
      </label>)}
    </div>}
    {ready?<label className="fi-confirm">
      <input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
      <span>I checked the dates, flights and {manual?money(selected[0].total,trip)+(selected[0].estimated?' estimated total':' total'):'totals'} for {party}.</span>
    </label>:basis&&selected.length>0&&(!manual||form.amount)&&<small className="fi-alert" role="status">
      {manual?'Check the airline, local times, flight number and price.':'Check who the price covers or deselect conflicting fares.'}
    </small>}
    <button type="button" className="primary" disabled={!ready||!confirmed}
      onClick={()=>{if(ready&&confirmed){onAdd(selected);close()}}}>
      <Check/>Add {selected.length>1?selected.length+' fares':'fare'} to comparison
    </button>
    <small className="fi-foot">Pasted text stays on this device. Added fares last for this window.</small>
  </div>
}
