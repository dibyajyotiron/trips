import React,{useId,useState} from 'react'
import {Airplane,Backpack,CaretDown,Clock,SuitcaseRolling} from '@phosphor-icons/react'
import {providerLinks} from '../provider-links.mjs'
import {AirlineLogo,SiteLogo} from './brand.jsx'
import {Link} from './extras.jsx'
import {airportFor} from './fare-search.mjs'
import {dayOffset,duration,flightLink} from './flight-offers.mjs'
import {dateLabel,money} from './planner.mjs'
import {groupFlights,siteName} from './provider-board.mjs'
import './provider-board.css'

const clock = value => value?.slice(11,16) || '—'
const day = value => value ? dateLabel(value.slice(0,10)) : ''
const amount = (v,trip) => (v.estimated?'≈ ':'')+money(v.total,trip).replace('\u00a0',' ')
const count = (n,name) => n+' '+name+(n===1?'':'s')
const city = code => airportFor(code)?.name
const label = (code,terminal) => compact([city(code),code,terminal&&'Terminal '+String(terminal).replace(/^terminal\s+/i,'')])
const stopText = n => !Number.isInteger(n)?'':n===0?'Nonstop':count(n,'stop')
const direction = (i,trip) => i===0?'Outbound':trip.tripType==='multi'?'Second flight':'Return'
const source = v => v.seller && v.seller!==siteName(v) ? v.seller : ''
const compact = values => values.filter(Boolean).join(' · ')
const pageSize = 25

// A nearby-airport return can depart from a different city, or arrive at
// another airport on the way home. Keep those exact legs in fallback links.
function exactSearch(trip,legs,links){
  const [out,back]=legs
  if(!out)return links
  const split=back&&(back.from!==out.to||back.to!==out.from)
  if(!trip.nearOrigin&&!trip.nearDestination&&out.from===trip.origin&&out.to===trip.destination&&!split&&links.length)return links
  return providerLinks({...trip,origin:out.from,destination:out.to,nearOrigin:false,nearDestination:false,
    returnAirport:back?.from||out.to,...(split&&{tripType:'multi',secondOrigin:back.from,secondDestination:back.to})
  }).filter(l=>l.kind==='flight')
}

function Endpoint({value,code,nearby,shift}){
  return <div className="ticket-point" data-nearby={nearby||undefined}>
    <time dateTime={value}>{clock(value)}{shift&&<sup title={day(value)}>{shift}</sup>}</time>
    <div>{code}{nearby&&<small>{city(code)||'Nearby'}</small>}</div>
  </div>
}

function FlightLeg({leg,index,trip}){
  const back=index>0,multi=trip.tripType==='multi'
  const from=back?(multi?trip.secondOrigin:trip.destination):trip.origin
  const to=back?(multi?trip.secondDestination:trip.origin):trip.destination
  const numbers=leg.flightNumbers?.join(' · ')
  const via=leg.via?.join(' · ')
  const layover=leg.stops===1&&duration(leg.layovers?.[0]?.minutes)
  return <div className="ticket-leg" role="group" aria-label={direction(index,trip)}>
    <div className="ticket-airline">
      <AirlineLogo leg={leg} airlines={leg.airlines}/>
      <div>
        <h4>{leg.airlines?.join(' + ')||'Flight'}</h4>
        {!!leg.aircraft?.length&&<small className="ticket-plane">{leg.aircraft.join(' / ')}</small>}
        <small>{numbers||'Economy'}{back||trip.tripType!=='oneway'?' · '+day(leg.departure):''}</small>
      </div>
    </div>
    <div className="ticket-path" data-direct={leg.stops===0||undefined}>
      <Endpoint value={leg.departure} code={leg.from} nearby={!!from&&from!==leg.from}/>
      <div className="ticket-route">
        <span>{duration(leg.minutes)}</span>
        <div className="ticket-track" aria-hidden="true">
          <div>{Array.from({length:Math.min(leg.stops||0,5)},(_,i)=><i key={i}/>)}</div>
          <Airplane weight="fill"/>
        </div>
        <span>{compact([stopText(leg.stops),via])}</span>
        {layover&&<small>{layover} layover</small>}
      </div>
      <Endpoint value={leg.arrival} code={leg.to} shift={dayOffset(leg)} nearby={!!to&&to!==leg.to}/>
    </div>
  </div>
}

function PriceSource({offer,trip,compare}){
  const site=siteName(offer),seller=source(offer)
  return <div className="ticket-site" title={seller?seller+' via '+site:site}>
    <span data-seller>{seller||site}</span>
    {seller&&<small>via {site}</small>}
    <SiteLogo name={site} size={18}/>
    {compare&&<b>{amount(offer,trip)}</b>}
  </div>
}

function FareStrip({group,trip,saving}){
  // Show different search sites first, then competing agencies on the same site.
  const {offers,bySite}=group
  const columns=[...bySite.values()]
  for(const v of offers){
    if(columns.length>=3)break
    if(!columns.some(a=>siteName(a)===siteName(v)&&a.seller===v.seller))columns.push(v)
  }
  const bag=offers[0].baggage
  return <div className="ticket-comparison">
    {columns.sort((a,b)=>a.total-b.total).map((offer,i)=>
      <PriceSource key={i} trip={trip} offer={offer} compare={columns.length>1}/>)}
    {columns.length===1&&bag?.cabin&&<span><Backpack aria-hidden/>Cabin · {bag.cabin}</span>}
    {columns.length===1&&bag?.checked&&<span><SuitcaseRolling aria-hidden/>Checked · {bag.checked}</span>}
    {columns.length===2&&saving&&<span className="ticket-saving">{saving} less</span>}
  </div>
}

function Segment({segment}){
  const s=segment
  return <div className="ticket-segment">
    <div className="ticket-event">
      <time dateTime={s.departure}>{clock(s.departure)}</time>
      <b>{label(s.from,s.departureTerminal)}</b>
      <small>{day(s.departure)}</small>
    </div>
    <div className="ticket-flight">
      <Airplane aria-hidden weight="fill"/>
      <span>{compact([duration(s.minutes),s.airline,s.flightNumber,s.aircraft||'Aircraft unlisted',
        s.operatedBy&&s.operatedBy!==s.airline&&'Operated by '+s.operatedBy])}</span>
    </div>
    <div className="ticket-event">
      <time dateTime={s.arrival}>{clock(s.arrival)}</time>
      <b>{label(s.to,s.arrivalTerminal)}</b>
      <small>{day(s.arrival)}</small>
    </div>
  </div>
}

function Journey({leg,index,trip}){
  // Never invent intermediate times from the overall journey duration.
  const {segments,layovers=[],stops,via=[]}=leg
  const summary=compact([duration(leg.minutes),stopText(stops)])
  const change=(place,i)=>{
    const stop=layovers[i]?.airport===place?layovers[i]:null
    return <div className="ticket-change" key={i}><Clock aria-hidden/>
      {compact([duration(stop?.minutes)?duration(stop.minutes)+' layover':'Layover',city(place)||place,city(place)&&place])}
      {!duration(stop?.minutes)&&' · Time unlisted'}
    </div>
  }
  return <div className="ticket-journey">
    <h4>{direction(index,trip)} <span>{summary}</span></h4>
    {segments?.length===stops+1 ? segments.map((s,i)=><React.Fragment key={i}>
      {i>0&&(segments[i-1].to===s.from?change(s.from,i-1):
        <div className="ticket-change">Airport change · {segments[i-1].to} → {s.from}</div>)}
      <Segment segment={s}/>
    </React.Fragment>) : <>
      <div className="ticket-event">
        <time dateTime={leg.departure}>{clock(leg.departure)}</time>
        <b>{label(leg.from)}</b><small>{day(leg.departure)}</small>
      </div>
      <div className="ticket-flight">
        <Airplane aria-hidden weight="fill"/>
        <span>{compact([leg.airlines?.join(' + '),leg.flightNumbers?.join(' · '),leg.aircraft?.join(' / ')||'Aircraft unlisted'])}</span>
      </div>
      {via.map(change)}
      {stops>0&&!via.length&&<div className="ticket-change">{stopText(stops)} · Airports and times unlisted</div>}
      <div className="ticket-event">
        <time dateTime={leg.arrival}>{clock(leg.arrival)}</time>
        <b>{label(leg.to)}</b><small>{day(leg.arrival)}</small>
      </div>
    </>}
  </div>
}

function Luggage({baggage}){
  if(!baggage?.cabin&&!baggage?.checked)return <div className="ticket-bags">
    <span><SuitcaseRolling aria-hidden/>Check bags with seller</span>
  </div>
  return <div className="ticket-bags">
    <span><Backpack aria-hidden/>Cabin · {baggage.cabin||'Unlisted'}</span>
    <span><SuitcaseRolling aria-hidden/>Checked · {baggage.checked||'Unlisted'}</span>
  </div>
}

function SellerPrices({offers,trip,links}){
  const notes=[...new Set(offers.map(v=>v.note).filter(Boolean))]
  return <div className="ticket-prices">
    <h4>{offers[0].partial?'Provisional prices':'Prices'} for {count(trip.adults,'adult')}</h4>
    {offers.map((v,i)=>{
      const site=siteName(v),url=flightLink(v,links),booking=v.linkType==='booking'&&url===v.url
      const singleTickets=site==='Skyscanner'&&!booking?links.filter(l=>l.id==='skyscanner'):[]
      const checked=Date.parse(v.checkedAt)
      const checkedAt=Number.isFinite(checked)&&new Date(checked).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
      const seller=source(v)
      return <div className="ticket-seller" key={i}>
        <div className="ticket-vendor">
          <SiteLogo name={site} size={24}/>
          <div><b>{seller||site}</b>
            <small>{compact([seller&&'via '+site,v.fareLabel,checkedAt])}</small>
          </div>
        </div>
        <Luggage baggage={v.baggage}/>
        <div className="ticket-total"><b>{amount(v,trip)}</b>
          {v.perAdult>0&&trip.adults>1&&<small>{money(v.perAdult,trip)} × {trip.adults}</small>}
        </div>
        {singleTickets.length>1?<div className="ticket-split">{singleTickets.map((l,j)=>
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
  const {offers,carriers,total,legs}=group
  const actual=group.trip||trip
  const best=offers[0]
  const sites=count(group.bySite.size,'site')
  const party=count(actual.adults,'adult')
  const each=best.perAdult>0?best.perAdult:total/actual.adults
  const next=offers.find(v=>siteName(v)!==siteName(best)||v.seller!==best.seller)
  const gap=next&&Math.round((next.total-total)*100)/100
  const saving=gap>0&&!best.partial&&((best.estimated||next.estimated?'≈ ':'')+money(gap,actual))
  return <article className="fare ticket" data-open={open||undefined}>
    <div className="ticket-top">
      <div className="ticket-schedule" id={id+'-schedule'}>
        {legs.length?legs.map((leg,i)=><FlightLeg key={i} leg={leg} index={i} trip={trip}/>):
          <div><h4>{carriers.join(' + ')||best.title||siteName(best)}</h4>
            <small>Schedule unavailable</small></div>}
        <FareStrip group={group} trip={actual} saving={saving}/>
      </div>
      <div className="ticket-cost">
        <div>
          <small>{best.partial?'Preview':sites} · {party}</small>
          <strong>{amount(best,actual)}</strong>
          {actual.adults>1&&<small>{money(each,actual)} per adult</small>}
        </div>
        <button className="ticket-expand" type="button" aria-expanded={open} aria-controls={id} aria-describedby={id+'-schedule'} onClick={()=>setOpen(!open)}>
          {open?'Hide details':offers.length>1?'Compare '+count(offers.length,'price'):'Flight details'}
          <CaretDown weight="bold" aria-hidden/>
        </button>
      </div>
    </div>
    <div hidden={!open} id={id}>{open&&<div className="ticket-detail">
      {saving&&<div className="ticket-saving">
        {source(best)||siteName(best)} is {saving} less than {source(next)||siteName(next)}
      </div>}
      {group.matchedByTime&&<div className="ticket-match">Matched by schedule. Confirm flight numbers with your seller.</div>}
      <div className="ticket-itinerary">
        {legs.map((leg,i)=><Journey key={i} leg={leg} index={i} trip={actual}/>)}
      </div>
      <SellerPrices offers={offers} trip={actual} links={exactSearch(trip,legs,links)}/>
    </div>}</div>
  </article>
}

function Tickets({groups,trip,links}){
  const [limit,setLimit]=useState(pageSize)
  return <>
    {groups.slice(0,limit).map(group=><Ticket key={group.key} {...{group,trip,links}}/>)}
    {groups.length>limit&&<button className="fare-more" onClick={()=>setLimit(limit+pageSize)}>
      Show {Math.min(pageSize,groups.length-limit)} more · {limit} of {groups.length}<CaretDown aria-hidden/>
    </button>}
  </>
}

export function FlightTickets({groups,trip,links=[],previews=[],references=[]}){
  const sky=groups.some(g=>g.offers.some(v=>v.provider==='Skyscanner'))||previews.some(v=>v.provider==='Skyscanner')
  if(!groups.length&&!previews.length&&!references.length)return null
  return <section className="flight-board provider-board" aria-label="Flight comparison">
    <Tickets {...{groups,trip,links}}/>
    {!!previews.length&&<details className="ticket-other" open={!groups.length}>
      <summary>Provisional fares · {previews.length}</summary>
      <small>These prices may cover only part of the trip. They’re excluded from the lowest total.</small>
      <Tickets groups={groupFlights(previews)} trip={trip} links={links}/>
    </details>}
    {!!references.length&&<details className="ticket-other" open={!groups.length&&!previews.length}>
      <summary>Research references · {references.length}</summary>
      {references.map(v=><Link key={v.id||v.url} href={flightLink(v,links)}>{siteName(v)} · {money(v.total,trip)}</Link>)}
    </details>}
    <small className="ticket-note">
      {groups.some(g=>g.offers.some(v=>v.estimated))&&'≈ marks an estimate based on the per-adult fare. '}
      Times are local to each airport. Confirm baggage and fees before booking.
      {sky&&<> <Link href="https://www.skyscanner.net/">Powered by Skyscanner</Link></>}
    </small>
  </section>
}
