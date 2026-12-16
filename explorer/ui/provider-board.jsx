import React,{useEffect,useId,useMemo,useState} from 'react'
import {CaretDown,Airplane} from '@phosphor-icons/react'
import {Link} from './extras.jsx'
import {dateLabel,money} from './planner.mjs'
import {dayOffset,duration,flightLink} from './flight-offers.mjs'
import {groupFlights,selectFlights,siteName} from './provider-board.mjs'
import './provider-board.css'

const time = t => t?.slice(11,16) || '—'
const source = v => v.partial ? 'Provisional' : v.sourceType==='import' ? 'Imported' : v.sourceType==='public' ? 'Public fare' : ''
const amount = (v,trip) => (v.estimated?'≈ ':'')+money(v.total,trip).replace('\u00a0',' ')
const count = (n,name) => n+' '+name+(n===1?'':'s')

function Connection({leg,index,trip}){
  const shift = dayOffset(leg)
  const stops = !Number.isInteger(leg.stops) ? '' : leg.stops===0 ? 'Nonstop' : count(leg.stops,'stop')
  const label = index===0 ? 'Outbound' : trip.tripType==='multi' ? 'Second flight' : 'Return'
  return <div className="ticket-segment" role="group" aria-label={label}>
    <h4>{leg.airlines?.join(' + ') || 'Flight'}<span>{leg.flightNumbers?.join(' · ')}</span></h4>
    <div className="ticket-path">
      <span>{time(leg.departure)}<small>{leg.from}{leg.departure&&' · '+dateLabel(leg.departure.slice(0,10))}</small></span>
      <div>
        <small>{[duration(leg.minutes),stops].filter(Boolean).join(' · ')}</small>
        <div className="ticket-line"><Airplane aria-hidden weight="fill"/></div>
        {!!leg.via?.length&&<small>via {leg.via.join(' · ')}</small>}
      </div>
      <span>{time(leg.arrival)}{shift&&<sup>{shift}</sup>}<small>{leg.to}</small></span>
    </div>
  </div>
}

function BestOnSite({site,offer,best,trip}){
  const seller=offer.seller&&offer.seller!==site?offer.seller:''
  return <div className="ticket-site" data-best={best||undefined}>
    <span>{seller||site}</span>
    <strong>{amount(offer,trip)}</strong>
    <small>{[seller&&'via '+site,source(offer)].filter(Boolean).join(' · ')}</small>
  </div>
}

function SellerPrices({offers,trip,links}){
  const notes=[...new Set(offers.map(v=>v.note).filter(Boolean))]
  return <div className="ticket-prices">
    {offers.map((v,i)=>{
      const site=siteName(v),url=flightLink(v,links),booking=v.linkType==='booking'&&url===v.url
      const singleTickets=!booking&&site==='Skyscanner'&&trip.tripType==='multi'&&links.filter(l=>l.id==='skyscanner')
      const checked=Date.parse(v.checkedAt)
      const checkedAt=Number.isFinite(checked)&&new Date(checked).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
      const seller=v.seller&&v.seller!==site?v.seller:''
      return <div className="ticket-seller" key={i}>
        <div><b>{seller||site}</b>
          <small>{[seller&&site,v.fareLabel,source(v),checkedAt].filter(Boolean).join(' · ')}</small>
        </div>
        <div><b>{amount(v,trip)}</b>{v.perAdult>0&&trip.adults>1&&<small>{money(v.perAdult,trip)} × {trip.adults}</small>}</div>
        {singleTickets?.length?<div className="ticket-split">{singleTickets.map((l,j)=>
          <Link key={j} href={l.url}>Search flight {j+1}</Link>)}</div>:
          <Link href={url}>{booking?'View fare':'Search '+site}</Link>}
      </div>
    })}
    {notes.map(note=><small key={note}>{note}</small>)}
  </div>
}

function Ticket({group,trip,links}){
  const [open,setOpen]=useState(false)
  const id=useId()
  const {legs,offers,bySite,total,carriers}=group
  // Prefer a price from every site on this schedule. Fill unused columns
  // with different sellers, never empty placeholders.
  const columns=[...bySite.values()]
  const used=new Set(columns.map(v=>JSON.stringify([siteName(v),v.seller])))
  for(const v of offers){
    const key=JSON.stringify([siteName(v),v.seller])
    if(columns.length>=3)break
    if(!used.has(key)){columns.push(v);used.add(key)}
  }
  columns.sort((a,b)=>a.total-b.total)
  // Showing each site once can hide the runner-up in the expanded seller list.
  const next=offers.find(v=>siteName(v)!==siteName(offers[0])||v.seller!==offers[0].seller)
  const saving=next&&next.total-total
  return <article className="fare ticket">
    <div className="ticket-top">
      <div className="ticket-schedule">
        {legs.length?legs.map((leg,i)=><Connection key={i} {...{leg,index:i,trip}}/>):
          <div><h4>{carriers.join(' + ')||offers[0].title||siteName(offers[0])}</h4>
            <small>Schedule unavailable</small></div>}
      </div>
      <div className="ticket-comparison">
        {columns.map((offer,i)=><BestOnSite key={i} site={siteName(offer)} trip={trip} offer={offer}
          best={!offers[0].partial&&columns.length>1&&offer.total===total}/>)}
      </div>
    </div>
    {group.matchedByTime&&<small className="ticket-match">Matched by schedule · Confirm flight numbers with the seller</small>}
    <button className="ticket-expand" type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>
      <small>{offers[0].partial?'Provisional':'Total'} for {count(trip.adults,'adult')}
        {offers[0].estimated&&offers[0].perAdult>0&&trip.adults>1&&' · '+money(offers[0].perAdult,trip)+' each'}</small>
      {saving>0&&!offers[0].partial&&<small className="ticket-saving">{(offers[0].estimated||next.estimated)?'≈ ':''}{money(Math.round(saving*100)/100,trip)} less than the next offer</small>}
      <span>{open?'Hide details':offers.length>1?'Compare '+count(offers.length,'price'):'Fare details'}<CaretDown/></span>
    </button>
    <div hidden={!open} id={id}>{open&&<SellerPrices {...{offers,trip,links}}/>}</div>
  </article>
}

function FlightList({quotes,trip,links,input,setVisible}){
  const [multiple,setMultiple]=useState(false)
  const [order,setOrder]=useState('price')
  const [airline,setAirline]=useState('')
  const [seller,setSeller]=useState('')
  const [stops,setStops]=useState('')
  const [limit,setLimit]=useState(25)
  const groups=useMemo(()=>groupFlights(quotes),[quotes])
  const airlines=[...new Set(groups.flatMap(g=>g.carriers))].sort()
  const sellers=[...new Set(quotes.map(v=>v.seller).filter(Boolean))].sort()
  const canFilterStops=groups.some(g=>g.stops===0)&&groups.some(g=>g.stops!==0)
  const canCompare=groups.some(g=>g.offers.length>1)
  const shown=selectFlights(groups,{order,airline:airlines.includes(airline)?airline:'',
    seller:sellers.includes(seller)?seller:'',stops:canFilterStops?stops:''}).filter(g=>!multiple||!canCompare||g.offers.length>1)
  useEffect(()=>{
    if(!setVisible)return
    const fares=shown.flatMap(g=>g.offers).sort((a,b)=>a.total-b.total)
    setVisible({input,fares})
  },[airline,stops,seller,multiple,input,setVisible])
  return <>
    <div className="ticket-tools">
      <b aria-live="polite">{count(shown.length,'option')}</b>
      {canCompare&&<button className="multi-prices" type="button" aria-pressed={multiple} onClick={()=>{setMultiple(!multiple);setSeller('')}}>2+ prices</button>}
      {airlines.length>1&&<select aria-label="Filter by airline" value={airline} onChange={e=>setAirline(e.target.value)}>
        <option value="">All airlines</option>{airlines.map(name=><option key={name}>{name}</option>)}
      </select>}
      {sellers.length>1&&<select aria-label="Filter by seller" value={seller} onChange={e=>{setSeller(e.target.value);setMultiple(false)}}>
        <option value="">All sellers</option>{sellers.map(name=><option key={name}>{name}</option>)}
      </select>}
      {canFilterStops&&<select aria-label="Filter by stops" value={stops} onChange={e=>setStops(e.target.value)}>
        <option value="">All stops</option><option value="direct">Nonstop</option>
        {groups.some(g=>g.stops>0&&Number.isFinite(g.stops))&&<option value="connection">With stops</option>}
      </select>}
      {groups.length>1&&<select aria-label="Sort flight fares" value={order} onChange={e=>setOrder(e.target.value)}>
        <option value="price">Lowest total</option><option value="departure">Earliest departure</option>
        <option value="minutes">Shortest trip</option><option value="stops">Fewest stops</option>
      </select>}
    </div>
    {shown.slice(0,limit).map(group=><Ticket key={group.key} {...{group,trip,links}}/>)}
    {!shown.length&&<button className="fare-more" onClick={()=>{setAirline('');setSeller('');setStops('');setMultiple(false)}}>No matches · Clear filters</button>}
    {shown.length>limit&&<button className="fare-more" onClick={()=>setLimit(limit+25)}>Show {Math.min(25,shown.length-limit)} more · {limit} of {shown.length} <CaretDown/></button>}
  </>
}

export function ProviderBoard({quotes,trip,links=[],setVisible}){
  const fares=quotes.filter(v=>v.sourceType!=='web'&&!v.partial)
  const previews=quotes.filter(v=>v.sourceType!=='web'&&v.partial)
  const references=quotes.filter(v=>v.sourceType==='web')
  const sky=quotes.some(v=>v.sourceType==='supplier'&&v.provider==='Skyscanner')
  return <section className="flight-board provider-board" aria-label="Flight comparison">
    {!!fares.length&&<FlightList quotes={fares} input={quotes} {...{trip,links,setVisible}}/>}
    {!!previews.length&&<details className="ticket-other" open={!fares.length}>
      <summary>Provisional fares · {previews.length}</summary>
      <small>These prices may cover only part of the trip. They’re excluded from the lowest total.</small>
      <FlightList quotes={previews} {...{trip,links}}/>
    </details>}
    {!!references.length&&<details className="ticket-other" open={!fares.length&&!previews.length}>
      <summary>Research references · {references.length}</summary>
      {references.map(v=><Link key={v.id||v.url} href={flightLink(v,links)}>{siteName(v)} · {money(v.total,trip)}</Link>)}
    </details>}
    <small className="ticket-note">
      {quotes.some(v=>v.estimated)&&'≈ marks an estimate based on the per-adult fare. '}
      Times are local. Check bags and payment fees before booking.
      {sky&&<> <Link href="https://www.skyscanner.net/">Powered by Skyscanner</Link></>}
    </small>
  </section>
}
