import React,{useEffect,useMemo,useRef,useState} from 'react'
import {AirplaneTilt,ArrowsLeftRight,ArrowRight,ClockCounterClockwise,GlobeHemisphereWest,OpenAiLogo,PlugsConnected,Check,CalendarBlank,Plus} from '@phosphor-icons/react'
import {MarketSelect} from './profile.jsx'
import {FlightDates} from './fare-dates.jsx'
import {dateLabel,money} from './planner.mjs'
import {resolveCountry} from './countries.mjs'
import {ProviderBoard} from './provider-board.jsx'
import {FareImport} from './fare-import.jsx'
import {providerLinks} from '../provider-links.mjs'
import {advertisementsFor,fareChannels,airportFor,cellKey,flightPlan,offersFor,scanSummary} from './fare-search.mjs'
import {Picker,Sheet,Link} from './extras.jsx'
import {gateways} from './gateways.mjs'
import Globe from './globe.jsx'
import './flight-explorer.css'

const labels={origin:'Departure',destination:'Arrival',secondOrigin:'Second departure',secondDestination:'Second arrival'}
const names={return:'Round trip',oneway:'One way',multi:'Multi-city'}
const short=t=>dateLabel(t.start)+(t.end?' – '+dateLabel(t.end):'')
const party=t=>t.adults+(t.adults===1?' adult':' adults')
const code=v=>v.provider?.toLowerCase().split(' ')[0]
const siteOrder=['wego','skyscanner','google']
const priceLabel=(v,t)=>(v.estimated?'≈ ':'')+money(v.total,t)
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
 const values=[...summary.prices.values()].filter(v=>v.sourceType!=='web').map(v=>v.total)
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
   <b>{v?(v.estimated?'≈ ':'')+fmt.format(v.total):value==='Queued'?'···':value==='Select'?'—':value}</b>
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

function Sites({trip,offers,searches,cell,suppliers,row,add}){
 const live=cell?.live
 const dated=live?.searchUrl||[...offers.fares,...offers.previews].find(v=>v.provider==='Wego'&&v.linkType==='search')?.url
 const waiting=row?.busy&&row.mode==='live'&&row.checking.includes(cellKey(trip))
 return <div className="flight-sites">
  {searches.map(l=>{
   const matches=offers.fares.filter(v=>code(v)===l.id)
   const quote=matches[0]
   const state=live?.sources?.find(s=>s.id===l.id)
   const connected=suppliers.some(s=>s.id===l.id&&s.configured)
   const active=!state&&waiting&&[...row.channels?.sites||[],...row.channels?.partners||[]].includes(l.id)
   const split=trip.tripType==='multi'&&l.id==='skyscanner'
   const manual=!connected&&(l.id==='skyscanner'||trip.tripType==='multi')
   const previews=offers.previews.some(v=>code(v)===l.id)
   const hint=active?'Checking…':state?.status==='error'?'Check failed':state?.status==='unavailable'?'Unavailable':
    previews?'Preview only':state?'No match':manual?'Import prices':connected?'Connected':
    live&&l.id==='google'?'Check sellers':'Public fares'
   return <div className="site-option" key={l.name} data-source={l.id}>
    <Link href={l.id==='wego'&&dated||l.url}>
     <span>{l.name}</span>
    </Link>
    {quote?<div className="site-min"><b>{priceLabel(quote,trip)}</b>
      <small>{quote.sourceType==='import'?'Imported':quote.estimated?'Est. total':'Group total'}</small></div>:
     manual&&!split?<button className="textLink" onClick={()=>add(l.id)} title={l.id==='skyscanner'?'Automatic pricing requires Skyscanner partner access. Add a price you found.':undefined}>+ Add prices</button>:
     <small className={active?'site-wait':''}>{split?'One leg only':hint}</small>}
   </div>
  })}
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

function Results({draft,setDraft,plan,row,summary,scans,suppliers,online,showMap,run}){
 const [adding,setAdding]=useState(null)
 const manual=draft.pinned
 const setManual=pinned=>setDraft({...draft,pinned})
 const selected=plan.cells.find(t=>cellKey(t)===manual)||summary.best?.t||plan.cells.find(t=>t.start===draft.start&&(!t.end||t.end===draft.end))||plan.cells[0]
 const key=cellKey(selected),cell=row?.items[key],best=summary.best
 const offers=useMemo(()=>offersFor(cell,selected),[cell,selected])
 const quotes=useMemo(()=>[...offers.fares,...offers.previews,...offers.references],[offers])
 const [visible,setVisible]=useState(null)
 const filtered=visible?.input===quotes?visible.fares:null
 const searches=providerLinks(selected).filter(l=>l.kind==='flight').sort((a,b)=>siteOrder.indexOf(a.id)-siteOrder.indexOf(b.id))
 const live=cell?.live
 const multi=selected.tripType==='multi'
 const sources=live?.sources?.filter(s=>['error','unavailable','empty'].includes(s.status))||[]
 const cost=best?.offer
 const many=plan.cells.length>1
 const hasGoogle=suppliers.some(s=>s.id==='google'&&s.configured)
 const matching=manual&&manual!==best?.key
 const priceCount=(filtered||offers.fares).length
 const listings=advertisementsFor(row?.listings,selected)
 const add=id=>{setManual(key);setAdding(id)}
 const more=(cursor,seller)=>{setManual(key);run('live',key,{partners:[],sites:['wego'],cursor,seller})}
 const outstanding=live?.sellers?.filter(s=>!live.checkedSellers?.includes(s.name)).length||0
 const doing=row?.busy&&row.mode==='live'&&row.checking.includes(key)
 const busy=doing&&!quotes.length
 return <section className="flight-view" aria-label="Flight prices">
  <div className="flight-heading"><div><small>{names[draft.tripType]} · Economy · {party(draft)}</small>
    <h2>{draft.origin} {draft.tripType==='return'?'⇄':'→'} {draft.destination}{multi&&'  ·  '+draft.secondOrigin+' → '+draft.secondDestination}</h2>
   </div><button className="textLink" onClick={showMap}><GlobeHemisphereWest/>Map</button></div>
  {cost&&many&&<button className="flight-low" onClick={()=>setManual(null)}>
    <span><small>{cost.sourceType==='web'?'Lowest web reference':row?.busy?'Lowest so far':'Lowest group fare'}</small>
     <strong>{priceLabel(cost,selected)}</strong></span>
    <span><b>{short(best.t)}</b><small>{[cost.seller,cost.provider,cost.estimated&&'Estimate',cost.sourceType==='import'&&'Imported'].filter(Boolean).join(' · ')}</small></span>
    {matching?<ArrowRight/>:<Check/>}
  </button>}
  <CalendarPrices {...{plan,summary,row,selected}} select={setManual}/>
  {many&&row&&!row.busy&&!row.error&&<small className="scan-result" role="status">{row.stopped?'Stopped. ':''}{summary.priced} of {plan.cells.length} dates priced{summary.prices.size>summary.priced?' · '+(summary.prices.size-summary.priced)+' with web references only':''}. {row.mode==='web'?'Confirm prices with the seller.':''}</small>}
  <div className="date-heading"><div><h3>{short(selected)} {(selected.end||selected.start).slice(0,4)}</h3>
    <small>{resolveCountry(plan.market)?.name} · {selected.currency}{priceCount?' · '+priceCount+(priceCount===1?' fare':' fares'):''}</small></div>
    <div className="compare-actions">
     {many&&online&&<button className="textLink" disabled={row?.busy} onClick={()=>run('live',key)} title={hasGoogle?'Uses up to 3 SerpApi searches':undefined}>Check sellers <ArrowRight/></button>}
     <button className="textLink" onClick={()=>add('skyscanner')}><Plus/> Add fares</button>
    </div>
  </div>
  <Sites {...{trip:selected,offers:filtered?{...offers,fares:filtered}:offers,cell,searches,suppliers,row,add}}/>
  {multi&&<small>Skyscanner links open individual legs. Only complete journeys are ranked.</small>}
  {many&&online&&hasGoogle&&<small>Checking sellers uses up to {selected.tripType==='oneway'?2:3} additional SerpApi searches.</small>}
  {cell?.error&&<small role="alert">{cell.error}</small>}
  {sources.length>0&&<details className="flight-notes" open={!quotes.length}><summary>Provider updates ({sources.length})</summary>{sources.map(s=><small key={s.id}>{s.name} · {s.note}</small>)}</details>}
  {busy&&<div className="flight-skeleton" aria-label="Looking for flights" role="status"><i/><i/><i/></div>}
  {!quotes.length&&!row?.busy&&!listings.length&&<p className="flight-help">
   {cell?.web&&!live&&online?'ChatGPT found no exact fares. Choose Compare fares to check flight schedules and prices directly.':
    live?'No fare matched these airports, dates and travellers. Try another date or add a price you found.':
    online?'Compare fares to see local flight times and group prices. Add a fare from any site to compare the same flight.':'Add both legs together, or connect a partner for multi-city fares.'}
   </p>}
  {cell?.imports?.length>0&&<div className="fare-import-info"><small>{cell.imports.length} imported · Only in this window</small><button className="textLink" onClick={()=>scans.imported(draft,plan,key,null)}>Clear imported fares</button></div>}
  {!!live?.sellers?.length&&<div className="wego-sellers">
   <select aria-label="Check another Wego seller" value="" disabled={row.busy} onChange={e=>{
     const seller=live.sellers.find(s=>s.cursor===e.target.value)
     if(seller)more(seller.cursor,seller.name)
   }}><option value="" disabled>Check a Wego seller ({live.sellers.length})</option>
    {live.sellers.map(s=><option key={s.cursor} value={s.cursor}>{s.name}</option>)}</select>
   {outstanding>0&&<button className="textLink" disabled={row.busy} onClick={()=>run('live',key,{partners:[],sites:['wego'],batch:true})}>Check {outstanding} more {outstanding===1?'seller':'sellers'}</button>}
   {live.sellerCursor&&<button className="textLink" disabled={row.busy} onClick={()=>more(live.sellerCursor,live.seller)}>More from {live.seller}</button>}
   {live.cursor&&<button className="textLink" disabled={row.busy} onClick={()=>more(live.cursor)}>More Wego flights <ArrowRight/></button>}
  </div>}
  {live?.sellerNote&&<small role="status">{live.sellerNote}</small>}
  {!!quotes.length&&<ProviderBoard key={key} quotes={quotes} trip={selected} links={searches} setVisible={setVisible}/>}
  {live?.cursor&&!live.sellers?.length&&<button className="secondary" disabled={row.busy} onClick={()=>more(live.cursor)}>Load more Wego flights <ArrowRight/></button>}
  <WebListings listings={listings} hasFares={!!offers.fares.length}/>
  {!!row?.sources.length&&<details className="flight-notes"><summary>ChatGPT sources for this search ({row.sources.length})</summary>
   {row.sources.map(v=><Link key={v.url} href={v.url}>{v.title}</Link>)}</details>}
  {adding&&<Sheet title="Add fares" close={()=>setAdding(null)} wide><FareImport trip={selected} links={searches}
   initialProvider={adding} close={()=>setAdding(null)} onAdd={quotes=>scans.imported(draft,plan,key,quotes)}/></Sheet>}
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
 const count=plan.cells.length
 const access=fareChannels(suppliers,draft.tripType,count>1)
 const online=!!(access.partners.length||access.sites.length)
 const sourceLabels=[...access.partners,...access.sites].map(s=>({google:'Google Flights',wego:'Wego',skyscanner:'Skyscanner'})[s]).join(' · ')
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
 const run=(mode,only=null,channels=null)=>{
  setMap(false);setFull(false)
  const next={...draft,pinned:only}
  setDraft(next)
  scans.start(next,plan,mode,only,!canWego,mode==='live'?channels||fareChannels(suppliers,draft.tripType,!only&&count>1):null)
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
    {row?.busy?<div className="scan-progress" role="status"><div><b>{row.mode==='web'?'Researching':row.broker?'Checking '+row.broker.name+' · '+row.broker.index+' of '+row.broker.count:row.channels?.seller?'Checking '+row.channels.seller:'Checking fares'}{row.total>1?' · '+row.completed+' of '+row.total:'…'}</b>
     <button className="textLink" onClick={()=>scans.cancel(row.id)}>Stop</button></div>
     <progress max={row.broker?.count||row.total} value={row.broker?row.broker.index-1:row.total>1?row.completed:undefined}/>
     {row.waitUntil>Date.now()+1000&&<small>Waiting for Wego · resumes at {new Date(row.waitUntil).toLocaleTimeString()}</small>}</div>:<>
     {online&&<button className="primary" disabled={!enabled} onClick={()=>run('live')}><AirplaneTilt weight="fill"/>{count>1?'Scan '+count+' date options':'Compare fares'}</button>}
     {online&&<small className="flight-caption">{sourceLabels} · Group prices{paid&&count>0?' · Up to '+billable+' paid SerpApi searches.':''}</small>}
     <button className={online?'secondary':'primary'} disabled={!enabled} onClick={()=>canResearch?run('web'):login()}>
      <OpenAiLogo/>{canResearch?'Research with ChatGPT':'Sign in with ChatGPT'}{count>1?' · '+count+' options':''}</button>
     {count>0&&<small className="flight-caption">{canResearch?'Uses '+Math.ceil(count/49)+' ChatGPT '+(count>49?'requests':'request')+' for public prices. Availability varies.':'Sign in to research public prices.'}</small>}
     {canWego&&!multi&&<button className="textLink wego-cta" onClick={connectWego}>Sign in to Wego for partner fares <ArrowRight/></button>}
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
  </div>:<Results key={plan.key} {...{draft,setDraft,plan,row,summary,scans,suppliers,online,run}} showMap={()=>setMap(true)}/>}
  {picker&&<Sheet title={labels[picker]+' airport'} close={()=>pick(null)}><Picker from select={a=>choose(picker,a)}/></Sheet>}
 </div>
}
