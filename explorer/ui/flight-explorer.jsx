import React,{useEffect,useMemo,useRef,useState} from 'react'
import {AirplaneTilt,ArrowsLeftRight,ArrowRight,ClockCounterClockwise,GlobeHemisphereWest,OpenAiLogo,PlugsConnected,Check,CalendarBlank} from '@phosphor-icons/react'
import {MarketSelect} from './profile.jsx'
import {FlightDates} from './fare-dates.jsx'
import {dateLabel,money} from './planner.mjs'
import {resolveCountry} from './countries.mjs'
import {FlightBoard} from './flight-offers.jsx'
import {providerLinks} from '../provider-links.mjs'
import {airportFor,cellKey,flightPlan,offersFor,scanSummary} from './fare-search.mjs'
import {Picker,Sheet,Link} from './extras.jsx'
import {gateways} from './gateways.mjs'
import Globe from './globe.jsx'
import './flight-explorer.css'

const labels={origin:'Departure',destination:'Arrival',secondOrigin:'Second departure',secondDestination:'Second arrival'}
const names={return:'Round trip',oneway:'One way',multi:'Multi-city'}
const short=t=>dateLabel(t.start)+(t.end?' – '+dateLabel(t.end):'')
const party=t=>t.adults+(t.adults===1?' adult':' adults')
const code=v=>v.provider?.toLowerCase().split(' ')[0]
const priceLabel=(v,t)=>money(v.total,t)
function AirportRow({draft,change,pick,second=false}){
 const from=second?'secondOrigin':'origin',to=second?'secondDestination':'destination'
 const field=id=>{
  const a=airportFor(draft[id])
  return <button aria-label={labels[id]+' airport'} onClick={()=>pick(id)}>
   <small>{id===to?'To':'From'}</small><b>{a?.id||'Where?'}</b><span>{a?.name||'Choose airport'}</span>
  </button>
 }
 return <div className="flight-pair">{field(from)}
  <button aria-label={second?'Reverse second flight':'Reverse airports'} disabled={!draft[to]} onClick={()=>change({[from]:draft[to],[to]:draft[from]})}><ArrowsLeftRight/></button>
  {field(to)}</div>
}

function CalendarPrices({plan,summary,row,selected,select}){
 const {outbound,inbound,cells}=plan,one=!inbound.length
 const chosen=cellKey(selected)
 const keys=useMemo(()=>new Set(cells.map(cellKey)),[plan])
 const scroll=useRef(null)
 const values=[...summary.prices.values()].filter(v=>v.sourceType==='supplier').map(v=>v.total)
 const low=Math.min(...values),high=Math.max(...values)
 const currency=cells[0].currency
 const fmt=new Intl.NumberFormat(currency==='INR'?'en-IN':'en-GB',{maximumFractionDigits:2})
 useEffect(()=>{
  const el=scroll.current?.querySelector('[aria-pressed=true]')
  if(!el||!scroll.current)return
  const r=el.getBoundingClientRect(),b=scroll.current.getBoundingClientRect()
  if(r.right>b.right||r.left<b.left+60)scroll.current.scrollLeft+=r.left-b.left-b.width/2+r.width/2
  if(r.bottom>b.bottom||r.top<b.top+40)scroll.current.scrollTop+=r.top-b.top-b.height/2+r.height/2
 },[chosen])
 const day=s=><><small>{new Date(s+'T12:00:00').toLocaleString('en-GB',{weekday:'short'})}</small>{dateLabel(s)}</>
 const price=(start,end)=>{
  const k=cellKey({start,end})
  if(!keys.has(k))return <td key={k} className="invalid">—</td>
  const v=summary.prices.get(k),cell=row?.items[k]
  const checking=row?.checking.includes(k)
  const win=summary.best?.key===k
  const value=v?.sourceType==='web'?'Web':checking?'Checking':cell?.error?'Error':cell?.live||cell?.web?'No quote':row?.busy?'Queued':'Select'
  const tone=win?'best':v?.sourceType==='web'?'web':!v?'':v.total<=low+(high-low)*.25?'low':'plain'
  return <td key={k}><button type="button" aria-pressed={chosen===k} data-tone={tone} onClick={()=>select(k)}
   aria-label={[start,end,win?'Lowest':'',v&&priceLabel(v,selected),v?.sourceType==='web'?'Web reference':v?'':value].filter(Boolean).join(' · ')}>
   {one&&<span>{day(start)}</span>}
   <b>{v?fmt.format(v.total):value==='Queued'?'···':value==='Select'?'—':value}</b>
   {win&&<small>{v?.sourceType==='web'?'Web low':'Lowest'}</small>}
   {!win&&v?.sourceType==='web'&&<small>Web</small>}
  </button></td>
 }
 if(cells.length===1)return null
 return <div className="flight-grid-wrap">
  <div><strong>{one?'Departure dates':selected.tripType==='multi'?'First flight →   Second ↓':'Depart →   Return ↓'}</strong><small>{currency} · {party(selected)}</small></div>
  <div className="flight-grid" ref={scroll}>
   <table className={one?'dateStrip':''} aria-label="Flight prices by date">
    {!one&&<thead><tr><th scope="col"><CalendarBlank aria-label="Date"/></th>{outbound.map(start=><th scope="col" key={start}>{day(start)}</th>)}</tr></thead>}
    <tbody>{(one?[null]:inbound).map(end=><tr key={end||'out'}>{!one&&<th scope="row">{day(end)}</th>}{outbound.map(start=>price(start,end))}</tr>)}</tbody>
   </table>
  </div>
 </div>
}

function Sites({trip,offers,searches,cell,suppliers}){
 const live=cell?.live
 const dated=[...offers.fares,...offers.previews].find(v=>v.provider==='Wego'&&v.linkType==='search')
 return <div className="flight-sites">
  {searches.map(l=>{
   const quote=offers.fares.find(v=>code(v)===l.id)
   const state=live?.sources?.find(s=>s.id===l.id)
   const connected=suppliers.some(s=>s.id===l.id&&s.configured)
   const hint=state?.status==='error'?'Check failed':state?.status==='unavailable'?'Unavailable':
    connected?(live?'No total':'Connected'):'Search site'
   const split=trip.tripType==='multi'&&l.id==='skyscanner'
   return <Link key={l.name} href={l.id==='wego'&&dated?.url||l.url}>
    <span>{l.name}<small>{split?'Single leg':quote?money(quote.total,trip):hint}</small></span>
   </Link>
  })}
 </div>
}

function Results({draft,setDraft,plan,row,summary,scans,suppliers,online,showMap}){
 const manual=draft.pinned
 const setManual=pinned=>setDraft({...draft,pinned})
 const selected=plan.cells.find(t=>cellKey(t)===manual)||summary.best?.t||plan.cells.find(t=>t.start===draft.start&&(!t.end||t.end===draft.end))||plan.cells[0]
 const key=cellKey(selected),cell=row?.items[key],best=summary.best
 const offers=offersFor(cell,selected)
 const searches=providerLinks(selected).filter(l=>l.kind==='flight')
 const live=cell?.live
 const multi=selected.tripType==='multi'
 const none=!offers.fares.length&&!offers.references.length&&!offers.previews.length
 const sources=live?.sources?.filter(s=>['error','unavailable'].includes(s.status))||[]
 const cost=best?.offer
 const many=plan.cells.length>1
 const hasGoogle=suppliers.some(s=>s.id==='google'&&s.configured)
 const matching=manual&&manual!==best?.key
 const sellerCount=new Set(offers.fares.map(v=>v.seller).filter(Boolean)).size
 return <section className="flight-view" aria-label="Flight prices">
  <div className="flight-heading"><div><small>{names[draft.tripType]} · Economy · {party(draft)}</small>
    <h2>{draft.origin} {draft.tripType==='return'?'⇄':'→'} {draft.destination}{multi&&'  ·  '+draft.secondOrigin+' → '+draft.secondDestination}</h2>
   </div><button className="textLink" onClick={showMap}><GlobeHemisphereWest/>Map</button></div>
  {cost&&<button className="flight-low" onClick={()=>setManual(null)}>
    <span><small>{cost.sourceType==='web'?'Lowest web reference':row?.busy?'Lowest so far':'Lowest group fare'}</small>
     <strong>{money(cost.total,selected)}</strong></span>
    <span><b>{short(best.t)}</b><small>{[cost.seller,cost.provider].filter(Boolean).join(' · ')}</small></span>
    {matching?<ArrowRight/>:<Check/>}
  </button>}
  <CalendarPrices {...{plan,summary,row,selected}} select={setManual}/>
  {row&&!row.busy&&!row.error&&<small className="scan-result" role="status">{row.stopped?'Stopped. ':''}{summary.priced} of {plan.cells.length} {many?'options':'option'} with complete fares{summary.prices.size>summary.priced?' · '+(summary.prices.size-summary.priced)+' with web references only':''}. {row.mode==='web'?'Public fares can be missing. Confirm prices with the seller.':''}</small>}
  <div className="date-heading"><div><h3>{short(selected)}</h3>
    <small>{(selected.end||selected.start).slice(0,4)} · {resolveCountry(plan.market)?.name} · {selected.currency}{sellerCount?' · '+sellerCount+(sellerCount===1?' seller':' sellers'):''}</small></div>
    {many&&online&&<button className="textLink" disabled={row?.busy} onClick={()=>scans.start(draft,plan,'live',key,suppliers.some(s=>s.id==='wego'&&s.configured))} title={hasGoogle?'Uses up to 3 SerpApi searches':undefined}>Check sellers <ArrowRight/></button>}
  </div>
  <Sites {...{trip:selected,offers,cell,searches,suppliers}}/>
  {multi&&<small>Skyscanner opens each leg separately. Enter both flights on Wego. Only complete itineraries are ranked.</small>}
  {many&&online&&hasGoogle&&<small>Checking sellers for a date can use up to {selected.tripType==='oneway'?2:3} additional SerpApi searches.</small>}
  {cell?.error&&<small role="alert">{cell.error}</small>}
  {sources.length>0&&<details className="flight-notes"><summary>Connection details ({sources.length})</summary>{sources.map(s=><small key={s.id}>{s.name} · {s.note}</small>)}</details>}
  {none&&!row?.busy&&<p className="flight-help">{live||cell?.web?'No complete price found for this date. Check the regional sites above.':
    online?'Compare connected sources to see airline and agency prices here.':'Connect Wego for in-app fares or open a regional search above. Check dates and travellers after redirects.'}</p>}
  {!none&&<FlightBoard key={key} q={selected} d={{id:selected.destination}} status={{}} Link={Link}
    finder={{offers:order=>offersFor(cell,selected,order),searches}}/>}
  {!!row?.sources.length&&<details className="flight-notes"><summary>ChatGPT sources for this search ({row.sources.length})</summary>
   {row.sources.map(v=><Link key={v.url} href={v.url}>{v.title}</Link>)}</details>}
 </section>
}

export function FlightExplorer({draft,setDraft,scans,rows,suppliers,open,connectWego,canResearch,login,full,setFull}){
 const [picker,pick]=useState(null)
 const [map,setMap]=useState(false)
 const plan=useMemo(()=>flightPlan(draft),[draft])
 const row=rows.find(r=>r.key===plan.key)
 const summary=useMemo(()=>scanSummary(plan,row),[plan,row])
 const origin=airportFor(draft.origin),to=airportFor(draft.destination)
 const multi=draft.tripType==='multi'
 const online=suppliers.some(s=>s.configured&&['google','wego','skyscanner'].includes(s.id)&&(!multi||s.id!=='wego'))
 const count=plan.cells.length
 const paid=suppliers.some(s=>s.configured&&s.id==='google')
 const canWego=!suppliers.some(s=>s.configured&&s.id==='wego')
 const enabled=!!count&&!row?.busy
 const change=patch=>{setDraft({...draft,pinned:null,...patch});setMap(false);setFull(false)}
 const choose=(field,a)=>{
  const patch={[field]:a.id}
  if(field==='destination'&&(!draft.secondOrigin||draft.secondOrigin===draft.destination))patch.secondOrigin=a.id
  if(field==='origin'&&(!draft.secondDestination||draft.secondDestination===draft.origin))patch.secondDestination=a.id
  change(patch);pick(null)
 }
 const run=mode=>{
  setMap(false);setFull(false)
  const next={...draft,pinned:null}
  setDraft(next)
  scans.start(next,plan,mode,null,!canWego)
 }
 const other=rows.filter(r=>r!==row)
 const billable=count*((draft.tripType==='oneway'?1:2)+(count===1?1:0))
 const usable=!!origin&&to?.id!==origin.id
 return <div className="body flight-explorer">
  <div className="panel"><div className="inner">
   <section className="flight-form" aria-label="Find flights">
    <div className="flight-heading"><h1>Find <em>flights</em></h1>
     <button className="textLink" onClick={()=>open('providers')}><PlugsConnected/>Connections</button></div>
    <div className="flight-type">{Object.entries(names).map(([tripType,title])=><button key={tripType} aria-pressed={draft.tripType===tripType}
     onClick={()=>change({tripType,...(tripType==='multi'&&{secondOrigin:draft.secondOrigin||draft.destination,secondDestination:draft.secondDestination||draft.origin})})}>{title}</button>)}</div>
    <AirportRow {...{draft,change,pick}}/>
    {multi&&<AirportRow {...{draft,change,pick}} second/>}
    <FlightDates {...{draft,change}}/>
    <div className="flight-options">
     <label>Travellers<select aria-label="Flight travellers" value={draft.adults} onChange={e=>change({adults:+e.target.value})}>
      {Array.from({length:9},(_,i)=><option key={i} value={i+1}>{party({adults:i+1})}</option>)}</select></label>
     <label>Currency<select aria-label="Flight currency" value={draft.currency} onChange={e=>change({currency:e.target.value})}>
      {['AED','INR','USD','EUR'].map(c=><option key={c}>{c}</option>)}</select></label>
     <label>Booking market<MarketSelect origin={draft.origin} marketOverride={draft.marketOverride} onChange={marketOverride=>change({marketOverride})}/></label>
    </div>
    {draft.destination&&plan.error&&<small className="flight-alert" role="alert">{plan.error}</small>}
    {row?.busy?<div className="scan-progress" role="status"><div><b>{row.mode==='web'?'Researching':'Checking fares'} · {row.completed} of {row.total}</b>
     <button className="textLink" onClick={()=>scans.cancel(row.id)}>Stop</button></div>
     <progress max={row.total} value={row.completed}/>
     {row.waitUntil>Date.now()+1000&&<small>Waiting for Wego · resumes at {new Date(row.waitUntil).toLocaleTimeString()}</small>}</div>:<>
     {online&&<button className="primary" disabled={!enabled} onClick={()=>run('live')}><AirplaneTilt weight="fill"/>{count>1?'Scan '+count+' date options':'Compare fares'}</button>}
     {online&&paid&&count>0&&<small className="flight-caption">Uses up to {billable} SerpApi searches. Your provider may charge for usage.</small>}
     <button className={online?'secondary':'primary'} disabled={!enabled} onClick={()=>canResearch?run('web'):login()}>
      <OpenAiLogo/>{canResearch?'Research with ChatGPT':'Sign in with ChatGPT'}{count>1?' · '+count+' options':''}</button>
     {count>0&&<small className="flight-caption">{canResearch?'Uses '+Math.ceil(count/49)+' ChatGPT '+(count>49?'requests':'request')+' for public prices. Availability varies.':'Sign in to research public prices.'}</small>}
     {canWego&&!multi&&<button className="textLink wego-cta" onClick={connectWego}>Connect Wego for airline and agency fares <ArrowRight/></button>}
    </>}
    {row?.error&&<p role="alert" className="flight-alert">{row.error}</p>}
    {!!other.length&&<div className="scan-history"><small><ClockCounterClockwise/>Recent flight searches</small>
     {other.map(r=><button key={r.key} onClick={()=>{setDraft(r.draft);setMap(false)}}><span>{r.draft.origin} → {r.draft.destination} · {r.draft.currency} / {flightPlan(r.draft).market}
      <small>{short({...r.draft,end:r.draft.tripType==='oneway'?null:r.draft.end})} · {flightPlan(r.draft).cells.length} {flightPlan(r.draft).cells.length===1?'option':'options'}</small></span>
      <small>{r.busy?r.completed+' / '+r.total:r.stopped?'Stopped':'View'}</small></button>)}</div>}
   </section>
  </div></div>
  {map||!count?<div className="flight-map">
   <Globe origin={origin||{id:draft.origin,name:draft.origin,lat:22,lng:30,unmapped:true}} results={usable&&to?[to]:[]} active={usable?to:null} selected="" full={full} onFull={()=>setFull(!full)}
    onSearch={()=>pick('destination')} showCost={()=>''} choose={a=>choose('destination',a)}
    country={name=>{const a=gateways[name]?.find(v=>v.id!==draft.origin&&!v.via);if(a)choose('destination',a);else pick('destination')}}/>
   {count>0&&<button className="flight-map-back" onClick={()=>{setMap(false);setFull(false)}}>View fares <ArrowRight/></button>}
  </div>:<Results key={plan.key} {...{draft,setDraft,plan,row,summary,scans,suppliers,online}} showMap={()=>setMap(true)}/>}
  {picker&&<Sheet title={labels[picker]+' airport'} close={()=>pick(null)}><Picker from select={a=>choose(picker,a)}/></Sheet>}
 </div>
}
