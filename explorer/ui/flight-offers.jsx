import React, {useState} from 'react'
import {Airplane,ArrowUpRight,ArrowsClockwise,CaretDown,Check,SlidersHorizontal} from '@phosphor-icons/react'
import {dateLabel,links,money} from './planner.mjs'
import {flightOffers,flightLink,dayOffset,duration} from './flight-offers.mjs'
import './flights.css'

const via = v => v.provider==='Google'?'Google Flights':v.provider
const clock = time => time?.slice(11,16)||'—'
function Leg({leg,back,multi}) {
 const change=dayOffset(leg)
 const stops=leg.stops===0?'Nonstop':Number.isInteger(leg.stops)?leg.stops+(leg.stops===1?' stop':' stops'):''
 return <div className="fare-leg">
  <div><b>{clock(leg.departure)}</b><small>{leg.from} · {leg.departure&&dateLabel(leg.departure.slice(0,10))}</small></div>
  <div className="fare-path">
   <span>{[duration(leg.minutes),stops].filter(Boolean).join(' · ')}</span>
   <div><Airplane weight="fill" aria-label={back?(multi?'Second flight':'Return'):'Outbound'}/></div>
  </div>
  <div><b>{clock(leg.arrival)}{change&&<sup>{change}</sup>}</b><small>{leg.to}</small></div>
 </div>
}

function Fare({offer:v,q,d,update,searches,Link}) {
 const use=!v.partial&&!d.perUnit?.flight&&Number(d.entered?.flight)===v.total
 const setAmount=()=>update({...d,entered:{...d.entered,flight:use?'':String(v.total)},perUnit:{...d.perUnit,flight:false}})
 const checked=Date.parse(v.checkedAt)
 const seller=v.seller&&v.seller!==v.provider?'Sold by '+v.seller:''
 const url=flightLink(v,searches)
 const heading=v.airlines?.join(' + ')||v.title||via(v)
 const booking=v.linkType==='booking'&&url===v.url
 return <article className="fare" data-picked={use||undefined}>
  <div className="fare-top">
   <div><h4>{heading}</h4><small>{[via(v),seller].filter(Boolean).join(' · ')}</small></div>
   <div><strong>{money(v.total,q)}</strong>
    <small>{v.partial?'Provisional':q.adults===1?'1 adult':q.adults+' adults'}{v.perAdult&&q.adults>1?' · '+money(v.perAdult,q)+' each':''}</small>
   </div>
  </div>
  {v.legs?.map((leg,i)=><Leg key={i} leg={leg} back={i===1} multi={v.tripType==='multi'}/>)}
  {v.partial&&!v.oneWay&&v.tripType!=='multi'&&v.legs?.length===1&&<small>Choose the return flight on {via(v)}.</small>}
  <div className="fare-actions">
   <details><summary>Details <CaretDown/></summary><div>
    {v.legs?.map((leg,i)=><small key={i}>{[leg.from+' → '+leg.to,leg.airlines?.join(', '),leg.flightNumbers?.join(' · ')].filter(Boolean).join(' · ')}</small>)}
    {Number.isFinite(checked)&&<small>Checked {new Date(checked).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})}</small>}
    {v.note&&<small>{v.note}</small>}
   </div></details>
   {update&&!v.partial&&<button type="button" aria-pressed={use} onClick={setAmount}
    title="Set or clear the group flight amount in your trip budget">{use?<><Check/>Clear total</>:'Use total'}</button>}
   <Link href={url}>{booking?'View fare':'Search'}</Link>
  </div>
 </article>
}

function FareList({items,row}) {
 const [limit,setLimit]=useState(3)
 const count=items.length
 return <>
  {items.slice(0,limit).map(row)}
  {count>3&&<div className="fare-pages">
   {limit<count&&<button className="fare-more" onClick={()=>setLimit(limit+5)}>Show {Math.min(count-limit,5)} more · {limit} of {count}<CaretDown/></button>}
   {limit>3&&<button className="fare-more" onClick={()=>setLimit(3)}>Show fewer</button>}
  </div>}
 </>
}

function filtersFor(items) {
 const unique=list=>[...new Set(list.filter(Boolean))].sort()
 return [
  ['Airline',unique(items.flatMap(v=>v.airlines||[])),(v,name)=>v.airlines?.includes(name)],
  ['Seller',unique(items.map(v=>v.seller)),(v,name)=>v.seller===name],
  ['Source',unique(items.map(v=>via(v))),(v,name)=>via(v)===name]
 ].filter(([,names])=>names.length>1)
}

export function FlightBoard({q,d,open,refresh,online,onConnect,status,update,Link,finder,exploreFlights}){
 const [order,setOrder]=useState('price')
 const [filter,setFilter]=useState('')
 const offers=finder?finder.offers(order):flightOffers(d,q,order)
 const groups=filtersFor([...offers.fares,...offers.previews])
 const group=offers.fares.length+offers.previews.length>3&&groups.find(([label,names])=>names.some(name=>label+' '+name===filter))
 const matches=v=>!group||group[2](v,filter.slice(group[0].length+1))
 const fares=offers.fares.filter(matches),previews=offers.previews.filter(matches)
 const {references}=offers
 const split=d.route?.returnAirport&&d.route.returnAirport!==d.id
 const searches=finder?.searches||links(d,q).filter(l=>l.kind==='flight')
 const wego=[...offers.fares,...offers.previews].find(v=>v.provider==='Wego'&&v.linkType==='search')
 const row=v=><Fare key={v.id||v.url} {...{offer:v,q,d,update,searches,Link}}/>
 const routes=split?q.origin+' → '+d.id+' · '+d.route.returnAirport+' → '+q.origin:q.origin+' ⇄ '+d.id
 const loading=!!status.prices
 const count=fares.length
 return <section className="flight-board" aria-label="Flight comparison">
  {!finder&&<>
  <div className="fare-head"><div><h3>Flights <span>{routes}</span></h3>
   <small>{split?'Multi-city':'Round trip'} · Economy · {q.adults} adult{q.adults===1?'':'s'} · {q.currency}</small></div>
   {!split&&(online?<button className="textLink" disabled={loading} onClick={refresh}><ArrowsClockwise/>{loading?'Checking':'Refresh'}</button>:
     <button className="textLink" onClick={onConnect}>Connect Wego <ArrowUpRight/></button>)}
  </div>
  <div className="fare-searches">{searches.map(l=><Link key={l.name}
   href={l.id==='wego'&&wego?flightLink(wego,searches)||l.url:l.url}>{l.name}</Link>)}</div>
  {split?<small>Choose multi-city on Wego or Google Flights. Skyscanner links open the two legs separately.</small>:
   !count&&!previews.length&&<small role="status">{loading?'Checking airline and agency prices for your dates…':
    online?'No matching return fare yet. Confirm dates and travellers on a search above.':
    'Open a search above or connect Wego to compare airline and agency prices here.'}</small>}
  {exploreFlights&&<button className="textLink fare-settings" onClick={exploreFlights}><Airplane/>Explore flexible dates</button>}
  </>}
  {!!groups.length&&offers.fares.length+offers.previews.length>3&&
   <select className="fare-filter" aria-label="Filter flights by airline, seller or source" value={group?filter:''} onChange={e=>setFilter(e.target.value)}>
    <option value="">All airlines and sellers</option>
    {groups.map(([label,names])=><optgroup label={label} key={label}>
     {names.map(name=><option key={name} value={label+' '+name}>{name}</option>)}
    </optgroup>)}
   </select>}
  {!!count&&<>
   <div className="fare-sort"><span>{count} {count===1?'fare':'fares'} · Group totals</span>
    {count>1&&<select aria-label="Sort flight fares" value={order} onChange={e=>setOrder(e.target.value)}>
     <option value="price">Lowest total</option><option value="minutes">Shortest trip</option><option value="stops">Fewest stops</option>
    </select>}
   </div>
   <FareList items={fares} row={row} key={filter+order}/>
   <small>Times are local to each airport. Check baggage and final fees with the seller.{update?' “Use total” updates the group budget.':''}</small>
  </>}
  {!!previews.length&&<details className="fare-previews" open={!count}>
   <summary>Provisional fares · {previews.length}</summary>
   <small>These searches are incomplete. Prices cover the group and stay out of your total.</small>
   <FareList items={previews} row={row} key={filter}/>
  </details>}
  {!!references.length&&<details className="fare-previews" open={finder&&!count}><summary>Research references · {references.length}</summary>
   {references.map(v=><Link key={v.id||v.url} href={flightLink(v,searches)}>{via(v)} · {money(v.total,q)}</Link>)}
  </details>}
  {!finder&&<button className="textLink fare-settings" onClick={()=>open('providers')}><SlidersHorizontal/>Price connections</button>}
 </section>
}
