import React,{useMemo,useRef,useState,useLayoutEffect} from 'react'
import {AirplaneTakeoff,AirplaneLanding,ArrowsLeftRight,ArrowRight,ClockCounterClockwise,GlobeHemisphereWest,OpenAiLogo,PlugsConnected,CalendarBlank,SlidersHorizontal,MagnifyingGlass,CaretLeft,CaretRight,MapTrifold,Users,Stop,Clock,Lightning,TrendDown} from '@phosphor-icons/react'
import {MarketSelect} from './profile.jsx'
import {FlightDates} from './fare-dates.jsx'
import {dateLabel,money} from './planner.mjs'
import {FlightTickets} from './provider-board.jsx'
import {groupFlights,selectFlights,siteName} from './provider-board.mjs'
import {flightInventory,activeFilters,filterGroups} from './flight-filters.mjs'
import {Filters} from './flight-filters.jsx'
import {SiteLogo} from './brand.jsx'
import {Jet} from './jet.jsx'
import {providerLinks} from '../provider-links.mjs'
import {googleFlightSearchUrl} from '../google-public.mjs'
import {advertisementsFor,fareChannels,airportFor,cellKey,flightPlan} from './fare-search.mjs'
import {Picker,Sheet,Link} from './extras.jsx'
import {gateways} from './gateways.mjs'
import Globe from './globe.jsx'
import './flight-explorer.css'

const labels={origin:'Departure',destination:'Arrival',secondOrigin:'Second departure',secondDestination:'Second arrival'}
const names={oneway:'One way',return:'Round trip',multi:'Multi-city'}
const short=t=>dateLabel(t.start)+(t.end?' – '+dateLabel(t.end):'')
const party=t=>t.adults+(t.adults===1?' adult':' adults')
const code=v=>v.provider?.toLowerCase().split(' ')[0]
const siteOrder=['wego','google','skyscanner']
const nonstopOnly=filters=>filters.stops?.length===1&&filters.stops[0]===0
const priceLabel=(v,t)=>(v.estimated?'≈ ':'')+money(v.total,t)
const actual=(offer,trip)=>[offer?.legs?.[0]?.from||trip.origin,offer?.legs?.[0]?.to||trip.destination].join(' → ')
const empty={}
function AirportRow({draft,change,pick,second=false}){
 const from=second?'secondOrigin':'origin',to=second?'secondDestination':'destination'
 const field=id=>{
  const a=airportFor(draft[id]),out=id===from,near=out?'nearOrigin':'nearDestination'
  return <div className="fx-airport">
   <button aria-label={labels[id]+' airport'} onClick={()=>pick(id)}>
    {out?<AirplaneTakeoff/>:<AirplaneLanding/>}
    <span><small>{out?'From':'To'}</small>
     <strong>{a?.name||(out?'Choose origin':'Where to?')}</strong></span>
    {a&&<b>{a.id}</b>}
   </button>
   {draft.tripType!=='multi'&&<label className="fx-near">
    <input type="checkbox" aria-label={'Add nearby '+(out?'departure':'arrival')+' airports'}
     checked={!!draft[near]} onChange={e=>change({[near]:e.target.checked})}/>Add nearby airports
   </label>}
  </div>
 }
 return <div className="flight-pair">{field(from)}
  <button className="fx-swap" aria-label={second?'Reverse second flight':'Reverse airports'} disabled={!draft[to]}
   onClick={()=>change({[from]:draft[to],[to]:draft[from],...(!second&&{nearOrigin:draft.nearDestination,nearDestination:draft.nearOrigin})})}><ArrowsLeftRight weight="bold"/></button>
  {field(to)}</div>
}

function CalendarPrices({plan,summary,row,selected,select}){
 const {outbound,inbound,cells}=plan,one=!inbound.length
 const chosen=cellKey(selected)
 const keys=useMemo(()=>new Set(cells.map(cellKey)),[plan])
 const scroll=useRef(null)
 const values=[...summary.prices.values()].filter(v=>v.sourceType!=='web').map(v=>v.total)
 const low=Math.min(...values),high=Math.max(...values)
 const currency=cells[0].currency
 const fmt=new Intl.NumberFormat(currency==='INR'?'en-IN':'en-GB',{maximumFractionDigits:2})
 // Fit whole columns and scroll in date increments, including at phone widths.
 const [width,setWidth]=useState(0)
 const labelWidth=one?0:94
 const visible=Math.min(outbound.length,7,Math.max(1,Math.floor((width-labelWidth)/(one?106:99))))
 const column=(width-labelWidth)/visible
 useLayoutEffect(()=>{
  const node=scroll.current
  if(!node||typeof ResizeObserver==='undefined')return
  const observer=new ResizeObserver(()=>setWidth(node.clientWidth))
  observer.observe(node)
  return ()=>observer.disconnect()
 },[cells.length])
 useLayoutEffect(()=>{
  const node=scroll.current,el=node?.querySelector('[aria-pressed=true]')
  if(!el||!width)return
  const i=outbound.indexOf(selected.start)
  const first=Math.round(node.scrollLeft/column)
  if(i<first||i>=first+visible||Math.abs(first*column-node.scrollLeft)>1)
   node.scrollLeft=Math.max(0,i-Math.floor(visible/2))*column
  const r=el.getBoundingClientRect(),b=node.getBoundingClientRect()
  if(!one&&(r.bottom>b.bottom||r.top<b.top+40))node.scrollTop+=r.top-b.top-b.height/2+r.height/2
 },[chosen,width,column,visible])
 function page(direction){
  const node=scroll.current
  if(node&&width)node.scrollLeft=(Math.round(node.scrollLeft/column)+direction*Math.max(1,visible-1))*column
 }
 const day=s=><>{new Date(s+'T12:00:00').toLocaleString('en-GB',{weekday:'short'})}, {dateLabel(s)}</>
 const price=(start,end)=>{
  const k=cellKey({start,end})
  if(!keys.has(k))return <td key={k} className="invalid">—</td>
  const v=summary.prices.get(k),cell=row?.items[k]
  const checking=row?.checking.includes(k)||row?.googleChecking?.includes(k)
  const win=summary.best?.key===k
  const value=v?.sourceType==='web'?'Web':checking?'Checking':cell?.error?'Error':cell?.live||cell?.web?'—':row?.busy?'Queued':'Select'
  const tone=win?'best':v?.sourceType==='web'?'web':!v?'':v.total<=low+(high-low)*.25?'low':'plain'
  return <td key={k}><button type="button" aria-pressed={chosen===k} data-tone={tone} onClick={()=>select(k)}
   aria-label={[start,end,win?'Lowest':'',v&&priceLabel(v,selected),v?.sourceType==='web'?'Web reference':v?'':value].filter(Boolean).join(' · ')}>
   {one&&<span>{day(start)}</span>}
   <b>{v?(v.estimated?'≈ ':'')+fmt.format(v.total):value==='Queued'?'···':value==='Select'?'—':value}</b>
   {one&&v&&(selected.nearOrigin||selected.nearDestination)&&<small>{actual(v,selected)}</small>}
   {win&&<small>{v?.sourceType==='web'?'Web low':'Lowest'}</small>}
   {!win&&v?.sourceType==='web'&&<small>Web</small>}
  </button></td>
 }
 if(cells.length===1)return null
 return <div className="flight-grid-wrap">
  <div><strong>{one?'Departure dates':selected.tripType==='multi'?'First flight →   Second ↓':'Depart →   Return ↓'}</strong><span>{currency} · {party(selected)}
   {outbound.length>visible&&<><button aria-label="Earlier dates" onClick={()=>page(-1)}><CaretLeft/></button>
   <button aria-label="Later dates" onClick={()=>page(1)}><CaretRight/></button></>}</span></div>
  <div className="flight-grid" ref={scroll}>
   <table className={one?'dateStrip':''} aria-label="Flight prices by date"
    style={width?{width:labelWidth+column*outbound.length,tableLayout:'fixed'}:undefined}>
    {!one&&<colgroup><col style={{width:labelWidth}}/><col span={outbound.length}/></colgroup>}
    {!one&&<thead><tr><th scope="col"><CalendarBlank aria-label="Date"/></th>{outbound.map(start=><th scope="col" key={start}>{day(start)}</th>)}</tr></thead>}
    <tbody>{(one?[null]:inbound).map(end=><tr key={end||'out'}>{!one&&<th scope="row">{day(end)}</th>}{outbound.map(start=>price(start,end))}</tr>)}</tbody>
   </table>
  </div>
 </div>
}

function WebListings({listings,hasFares}){
 if(!listings.length)return null
 return <details className="flight-notes ads" open={!hasFares}>
  <summary>Advertised prices · {listings.length}</summary>
  <small>ChatGPT found these public listings. Check the dates and availability. They don’t count toward the lowest total.</small>
  {listings.map((v,i)=><div key={i}>
   <div><a href={v.url} target="_blank" rel="noreferrer noopener">{[v.provider,v.airline,v.flightNumber].filter(Boolean).join(' · ')} ↗</a>
    <small>{v.start?short(v):'Route guide · date unconfirmed'} {v.departure&&' · '+v.departure+(v.arrival?' – '+v.arrival:'')}{v.evidence==='reported'?' · Reported by ChatGPT':''}</small></div>
   <div><b>{v.currency} {v.amount.toLocaleString('en-GB')}</b>
    <small>{v.scope==='group'?party(v):v.scope==='adult'?'Per adult':'Starting price'}</small></div>
  </div>)}
 </details>
}

function AirportCoverage({trip,nearby,working,filters,offers}){
 const {origins,destinations,alternatives=[],checkedPairs=[],failedPairs=[]}=nearby
 const pairs=[{origin:trip.origin,destination:trip.destination},...alternatives]
 const route=({origin,destination})=>origin+destination
 const checked=new Set(checkedPairs.map(route)),failed=new Set(failedPairs.map(route))
 const airports=<span>{origins.join(' / ')} → {destinations.join(' / ')}</span>
 const note=<>
  {!!nearby.unresolved?.length&&<small>Nearby list unavailable for {nearby.unresolved.join(', ')}. Searching that airport only.</small>}
  {!!nearby.archived?.length&&<small>Airport list from the Google Flights guide of 16 Dec 2026.</small>}
 </>
 if(!alternatives.length)return <div className="fx-coverage">{airports}{note}</div>
 return <details className="fx-pairs">
  <summary>
   {airports}
   <span>Wego checked {checked.size} of {pairs.length} routes{failed.size?' · '+failed.size+' unavailable':''}</span>
  </summary>
  <div className="fx-pair-list">
   {pairs.map(pair=>{
    const id=route(pair)
    const fare=offers.find(q=>q.legs?.[0]?.from===pair.origin&&q.legs[0].to===pair.destination)
    const status=checked.has(id)?'Checked':failed.has(id)?'Unavailable':working?'Pending':'Unchecked'
    const href=googleFlightSearchUrl({...trip,...pair,nearOrigin:false,nearDestination:false},{nonstop:nonstopOnly(filters)})
    return <div className="fx-pair" key={id}>
     <b>{pair.origin} → {pair.destination}</b><span>Wego · {status}</span>
     <strong>{fare?priceLabel(fare,trip):'—'}</strong>
     <Link href={href}>Google Flights</Link>
    </div>
   })}
  </div>
  <small>Prices include all matching providers. Allow for transfers between airports.</small>{note}
 </details>
}

function Sites({trip,offers,searches,cell,row,suppliers,filters,previews}){
 const live=cell?.live
 const waiting=row?.busy&&row.mode==='live'&&row.checking.includes(cellKey(trip))
 const wegoURL=live?.searchUrl||offers.find(v=>code(v)==='wego'&&v.linkType==='search')?.url
 return <div className="flight-sites">
  {searches.map(l=>{
   const quote=offers.find(v=>code(v)===l.id)
   const state=live?.sources?.find(s=>s.id===l.id)
   const sky=l.id==='skyscanner',gf=l.id==='google'
   const pending=!quote&&(gf&&row?.googleChecking?.includes(cellKey(trip))||!state&&waiting&&[...row.channels?.sites||[],...row.channels?.partners||[]].includes(l.id))
   const available=suppliers.some(s=>s.id===l.id&&s.configured)
   const matched=quote&&quote.legs?.[0]
   const siteUrl=gf?googleFlightSearchUrl(trip,{...live?.nearby,nonstop:nonstopOnly(filters)}):l.id==='wego'?(matched&&(matched.from!==trip.origin||matched.to!==trip.destination)?
    (quote.linkType==='search'&&quote.url)||providerLinks({...trip,origin:matched.from,destination:matched.to}).find(p=>p.id==='wego')?.url:wegoURL):null
   const url=new URL(siteUrl||l.url)
   if(sky&&nonstopOnly(filters))url.searchParams.set('preferDirects','true')
   const message=quote?priceLabel(quote,trip):pending?'Checking…':previews.some(v=>code(v)===l.id)?'Preview only':(sky&&!available)?'Open search':
    state?'Check site':'Search'
   return <Link href={url.href} className={'fx-site'+(quote?' quoted':'')} key={l.name}>
    <SiteLogo name={l.name.split(' · ')[0]} size={20}/><span>{l.name}</span>
    <b className={quote?'site-min':''}>{message}</b>
   </Link>
  })}
 </div>
}
function FareOrder({groups,trip,order,setOrder}){
 const fast=selectFlights(groups,{order:'minutes'})[0]
 const direct=groups.find(g=>g.stops===0)
 const tabs=[['price','Cheapest',TrendDown,groups[0]],['minutes','Fastest',Lightning,fast],['stops','Fewest stops',AirplaneTakeoff,direct||selectFlights(groups,{order:'stops'})[0]]]
 return <div className="fx-sort">
  {tabs.map(([id,label,Icon,g])=><button key={id} aria-pressed={order===id} onClick={()=>setOrder(id)}>
    <Icon weight="bold"/><span>{label}{g&&<small>{priceLabel(g.offers[0],trip)}</small>}</span></button>)}
  <button aria-pressed={order==='departure'} onClick={()=>setOrder('departure')}><Clock/><span>Departure<small>Earliest first</small></span></button>
 </div>
}

function WegoTools({live,row,more,all}){
 if(!live)return null
 const outstanding=live.sellers?.filter(s=>!live.checkedSellers?.includes(s.name)).length||0
 if(!live.cursor&&!live.sellers?.length&&!live.sellerNote)return null
 return <div className="wego-sellers">
  {!!live.sellers?.length&&<select aria-label="Check another Wego seller" value="" disabled={row.busy} onChange={e=>{
    const seller=live.sellers.find(s=>s.cursor===e.target.value)
    if(seller)more(seller.cursor,seller.name)
   }}><option value="" disabled>Wego sellers ({live.sellers.length})</option>
   {live.sellers.map(s=><option key={s.cursor} value={s.cursor}>{s.name}</option>)}</select>}
  {outstanding>0&&<button disabled={row.busy} onClick={all}>Check {outstanding} more {outstanding===1?'seller':'sellers'}</button>}
  {live.sellerCursor&&<button disabled={row.busy} onClick={()=>more(live.sellerCursor,live.seller)}>More from {live.seller}</button>}
  {live.cursor&&<button disabled={row.busy} onClick={()=>more(live.cursor)}>More Wego flights <ArrowRight/></button>}
  {!!live.sellerNote&&<small role="status">{live.sellerNote}</small>}
 </div>
}

function RoutePreview({draft,showMap}){
 return <button className="fx-scene" onClick={showMap} aria-label="Open route map">
  <svg className="fx-trail" viewBox="0 0 300 112" preserveAspectRatio="none" aria-hidden="true">
   <path d="M-10 102 Q 82 88,149 50" fill="none" stroke="#ffffff97" strokeWidth="2" strokeDasharray="4 5"/>
  </svg>
  <span className="fx-jet"><Jet/></span>
  <span className="fx-route"><span>{draft.origin} {draft.tripType==='return'?'⇄':'→'} {draft.destination}</span><MapTrifold/></span>
 </button>
}

function Results({draft,setDraft,plan,row,scans,suppliers,online,showMap,run}){
 const [drawer,toggle]=useState(false)
 const filters=draft.filters||empty,order=draft.order||'price'
 const summary=useMemo(()=>flightInventory(plan,row,filters),[plan,row,filters])
 const best=summary.best
 const selected=plan.cells.find(t=>cellKey(t)===draft.pinned)||best?.t||plan.cells.find(t=>t.start===draft.start&&(!t.end||t.end===draft.end))||plan.cells[0]
 const key=cellKey(selected),cell=row?.items[key],live=cell?.live
 const day=summary.days.get(key)
 const groups=selectFlights(day.shown,{order})
 const offers=day.shown.flatMap(g=>g.offers).sort((a,b)=>a.total-b.total)
 const previews=activeFilters(filters)?filterGroups(groupFlights(day.previews),filters).flatMap(g=>g.offers):day.previews
 const many=plan.cells.length>1
 const listings=advertisementsFor(row?.listings,selected)
 const searches=providerLinks(selected).filter(l=>l.kind==='flight').sort((a,b)=>siteOrder.indexOf(a.id)-siteOrder.indexOf(b.id))
 const focus=k=>{setDraft({...draft,pinned:k});scans.focus(plan,k||best?.key)}
 const update=patch=>setDraft({...draft,filters:{...filters,...patch}})
 const nearby=live?.nearby
 const active=activeFilters(filters)
 const filterPane=<Filters trip={selected} groups={day.groups} filters={filters} update={update} reset={()=>setDraft({...draft,filters:{}})}/>
 const showCount=groups.length+' of '+day.groups.length+' flights'
 const legCheck=!row?.busy&&many&&online
 const doing=row?.busy&&row.mode==='live'||row?.googleChecking?.includes(key)
 const extra=live?.sources?.filter(s=>s.status==='error'||s.status==='unavailable')||[]
 const fare=best?.offer
 return <div className="fx-columns">
  <div className="fx-sidebar"><RoutePreview draft={draft} showMap={showMap}/>{filterPane}</div>
  <section className="flight-view" aria-label="Flight prices">
   {many&&<div className="fx-calendar">
    {fare&&<button className="flight-low" onClick={()=>focus(null)}>
     <b>{fare.sourceType==='web'?'Web reference':row?.busy?'Lowest so far':'Lowest fare'} · {priceLabel(fare,selected)}</b>
     <span>{short(best.t)} · {actual(fare,best.t)} · {fare.seller||siteName(fare)}</span><ArrowRight/></button>}
    <CalendarPrices {...{plan,summary,row,selected}} select={focus}/>
   </div>}
   <div className="date-heading"><div>
    <h3>{short(selected)} {(selected.end||selected.start).slice(0,4)}</h3>
    <small>{day.groups.length?showCount+' · ':''}{party(selected)} · Economy</small>
   </div>
   <div className="fx-actions">
    {legCheck&&<button onClick={()=>run('live',key)} title={suppliers.some(s=>s.configured&&s.id==='google')?'Uses up to 3 SerpApi searches':undefined}>Check sellers <ArrowRight/></button>}
    <button className="fx-open-filter" onClick={()=>toggle(true)}><SlidersHorizontal/> Filters {active||''}</button>
    <button onClick={showMap} aria-label="Show route map"><GlobeHemisphereWest/>Map</button>
   </div></div>
   <Sites trip={selected} {...{offers,searches,cell,row,suppliers,filters,previews}}/>
   {nearby&&<AirportCoverage trip={selected} nearby={nearby} working={doing} filters={filters} offers={offers}/>}
   {!!extra.length&&<details className="flight-notes"><summary>Provider updates ({extra.length})</summary>{extra.map(s=><small key={s.id}>{s.name} · {s.note}</small>)}</details>}
   {selected.tripType==='multi'&&<small>Skyscanner opens each leg separately. Only whole trips are ranked.</small>}
   {cell?.error&&<small role="alert">{cell.error}</small>}
   {day.groups.length>0&&<FareOrder groups={day.shown} trip={selected} order={order} setOrder={v=>setDraft({...draft,order:v})}/>}
   {doing&&!day.groups.length&&<div className="flight-skeleton" role="status"><span>Looking for fares on {short(selected)}…</span><i/><i/></div>}
   {!!day.groups.length&&!groups.length&&<div className="fx-empty">No flights match these filters. <button onClick={()=>setDraft({...draft,filters:{}})}>Clear filters</button></div>}
   {!doing&&!day.groups.length&&!previews.length&&(!listings.length&&!day.references.length||!!active)&&<div className="fx-empty">
    {active&&(day.references.length||listings.length)?'Research references have no confirmed schedule. Clear filters to see them.':
     cell?.web&&!live&&online?'No confirmed fares from research. Choose Compare fares to search flight schedules.':
     live?'No complete price returned. Choose another date or open a provider above.':
     online?'Choose Compare fares to see flight times and group prices.':'Connect a flight partner or use ChatGPT for multi-city research.'}
   </div>}
   {(!!live?.sellers?.length||!!live?.cursor)&&<WegoTools live={live} row={row}
    more={(cursor,seller)=>run('live',key,{partners:[],sites:['wego'],cursor,seller})}
    all={()=>run('live',key,{partners:[],sites:['wego'],batch:true})}/>}
   <FlightTickets key={key} groups={groups} trip={selected} links={searches}
    previews={previews}
    references={active?[]:day.references}/>
   {!active&&<WebListings listings={listings} hasFares={!!offers.length}/>}
   {!!row?.sources.length&&<details className="flight-notes"><summary>ChatGPT sources for this search ({row.sources.length})</summary>
    {row.sources.map(v=><Link key={v.url} href={v.url}>{v.title}</Link>)}</details>}
  </section>
  {drawer&&<Sheet title="Flight filters" close={()=>toggle(false)}><div className="fx-mobile-filter">{filterPane}
    <button className="fx-go" onClick={()=>toggle(false)}>Show {groups.length} flights</button></div></Sheet>}
 </div>
}

export function FlightExplorer({draft,setDraft,scans,rows,suppliers,open,canResearch,login,full,setFull}){
 const [picker,pick]=useState(null),[map,setMap]=useState(false),[history,setHistory]=useState(false)
 const plan=useMemo(()=>flightPlan(draft),[draft])
 const row=rows.find(r=>r.key===plan.key)
 const origin=airportFor(draft.origin),to=airportFor(draft.destination)
 const multi=draft.tripType==='multi',many=plan.cells.length>1,count=plan.cells.length
 const access=fareChannels(suppliers,draft.tripType,many,draft)
 const online=!!(access.partners.length||access.sites.length)
 const paid=suppliers.some(s=>s.configured&&s.id==='google')
 const enabled=!!count&&!row?.busy
 const change=patch=>{
  const newRoute=['origin','destination','tripType','nearOrigin','nearDestination','secondOrigin','secondDestination'].some(k=>k in patch)
  setDraft({...draft,pinned:null,...(newRoute&&{filters:{stops:draft.filters?.stops}}),...patch})
  setMap(false);setFull(false)
 }
 const choose=(field,a)=>{
  const patch={[field]:a.id}
  if(field==='destination'&&(!draft.secondOrigin||draft.secondOrigin===draft.destination))patch.secondOrigin=a.id
  if(field==='origin'&&(!draft.secondDestination||draft.secondDestination===draft.origin))patch.secondDestination=a.id
  change(patch);pick(null)
 }
 const run=(mode,only=null,channels=null)=>{
  setMap(false);setFull(false)
  const anchor=plan.cells.find(t=>t.start===draft.start&&(!t.end||t.end===draft.end))||plan.cells[0]
  const pinned=only||(many&&!paid&&mode==='live'?(draft.pinned||cellKey(anchor)):null)
  const next={...draft,pinned}
  setDraft(next)
  scans.start(next,plan,mode,only,!!suppliers.find(s=>s.id==='wego'&&s.configured),
    mode==='live'?channels||fareChannels(suppliers,draft.tripType,!only&&many,draft):null)
 }
 const billable=count*((draft.tripType==='oneway'?1:2)+(count===1?1:0))
 const usable=!!origin&&to?.id!==origin.id
 const filters=draft.filters||empty
 const direct=nonstopOnly(filters)
 const stop=()=>scans.cancel(row.id)
 const scansRunning=row?.busy||row?.googleChecking?.length>0
 const research=()=>canResearch?run('web'):login()
 const cta=online?(many?'Scan '+count+' date options':'Compare fares'):canResearch?'Research with ChatGPT':'Sign in with ChatGPT'
 return <div className="body flight-explorer">
  <div className="fx-search">
   <section className={'flight-form '+draft.tripType} aria-label="Find flights">
    <div className="fx-between fx-controls">
     <div className="flight-type">{Object.entries(names).map(([tripType,title])=><button key={tripType} aria-pressed={draft.tripType===tripType}
      onClick={()=>change({tripType,...(tripType==='multi'&&{secondOrigin:draft.secondOrigin||draft.destination,secondDestination:draft.secondDestination||draft.origin})})}>{title}</button>)}</div>
     <div className="fx-settings">
      <label><Users/><select aria-label="Flight travellers" value={draft.adults} onChange={e=>change({adults:+e.target.value})}>
       {Array.from({length:9},(_,i)=><option key={i} value={i+1}>{party({adults:i+1})}</option>)}</select></label>
      <span>Economy</span>
      <select aria-label="Flight currency" value={draft.currency} onChange={e=>change({currency:e.target.value})}>
       {['AED','INR','USD','EUR'].map(c=><option key={c}>{c}</option>)}</select>
      <MarketSelect compact origin={draft.origin} marketOverride={draft.marketOverride} onChange={marketOverride=>change({marketOverride})}/>
      <button aria-label="Price connections" title="Price connections" onClick={()=>open('providers')}><PlugsConnected/></button>
      {!!rows.length&&<button aria-label="Recent flight searches" onClick={()=>setHistory(true)} title="Recent searches"><ClockCounterClockwise/></button>}
     </div>
    </div>
    <div className="fx-fields">
     <div className="fx-ports"><AirportRow {...{draft,change,pick}}/>{multi&&<AirportRow {...{draft,change,pick}} second/>}</div>
     <FlightDates {...{draft,change}}/>
     {scansRunning?<div className="scan-progress" role="status">
       <button onClick={stop}><Stop weight="fill"/>Stop</button>
       <progress max={row.broker?.count||row.total} value={row.broker?row.broker.index-1:row.total>1?row.completed:undefined}/>
      </div>:<button className="fx-go" disabled={!enabled} onClick={()=>online?run('live'):research()}><MagnifyingGlass weight="bold"/>{cta}</button>}
    <div className="fx-under">
     <label className="fx-near"><input type="checkbox" aria-label="Direct flights only" checked={!!direct} onChange={e=>setDraft({...draft,filters:{...filters,stops:e.target.checked?[0]:[]}})}/>Direct flights only</label>
     {scansRunning?<span role="status">{row.mode==='web'?'Researching':row.broker?'Checking '+row.broker.name:!row.busy?'Checking Google Flights':row.waitUntil>Date.now()+1000?'Waiting for Wego':'Finding flights'}{row.total>1?' · '+row.completed+' of '+row.total+' checks':''}</span>:
      online&&canResearch&&<button disabled={!enabled} onClick={research} title={'Exact airports · '+Math.ceil(count/49)+' ChatGPT requests'}><OpenAiLogo/>Research with ChatGPT{count>1?' · '+Math.ceil(count/49):''}</button>}
     {paid&&count>0&&<small>Up to {billable} paid SerpApi searches.</small>}
    </div>
    </div>
    {draft.destination&&plan.error&&<small className="flight-alert" role="alert">{plan.error}</small>}
    {row?.error&&<p role="alert" className="flight-alert">{row.error}</p>}
   </section>
  </div>
  {map||!count?<div className="flight-map">
   <Globe introZoom={1.04} origin={origin||{id:draft.origin,name:draft.origin,lat:22,lng:30,unmapped:true}} results={usable&&to?[to]:[]} active={usable?to:null} selected="" full={full} onFull={()=>setFull(!full)}
    onSearch={()=>pick('destination')} showCost={()=>''} choose={a=>choose('destination',a)}
    country={name=>{const a=gateways[name]?.find(v=>v.id!==draft.origin&&!v.via);if(a)choose('destination',a);else pick('destination')}}/>
   {count>0&&<button className="flight-map-back" onClick={()=>{setMap(false);setFull(false)}}>View fares <ArrowRight/></button>}
  </div>:<Results key={plan.key} {...{draft,setDraft,plan,row,scans,suppliers,online,run}} showMap={()=>setMap(true)}/>}
  {picker&&<Sheet title={labels[picker]+' airport'} close={()=>pick(null)}><Picker from select={a=>choose(picker,a)}/></Sheet>}
  {history&&<Sheet title="Flight searches" close={()=>setHistory(false)}><div className="scan-history">
   {rows.map(r=><button key={r.key} onClick={()=>{setDraft(r.draft);setMap(false);setHistory(false)}}><span>{r.draft.origin} → {r.draft.destination} · {r.draft.currency}
     <small>{short({...r.draft,end:r.draft.tripType==='oneway'?null:r.draft.end})} · {party(r.draft)}{r.draft.nearDestination||r.draft.nearOrigin?' · Nearby':''}</small></span>
     <small>{r.busy?r.completed+' / '+r.total:r.stopped?'Stopped':'View'}</small></button>)}</div></Sheet>}
 </div>
}
