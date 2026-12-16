import React,{useRef,useState,useEffect} from 'react'
import {ArrowUpRight,ArrowLeft,ArrowRight,BookmarkSimple,GlobeHemisphereEast,MapPin,MagnifyingGlass,UserCircle,Check,X,Sun,Train,IdentificationCard as Passport,Plus,CopySimple,OpenAiLogo,CaretDown,CaretRight,ArrowsClockwise,NotePencil,Scales,Buildings,AirplaneTilt,CalendarBlank,Users,SlidersHorizontal,Wallet,Minus,Clock,Compass} from '@phosphor-icons/react'
import {gateways,airports} from './gateways.mjs'
import {names} from './map.mjs'
import {eligibleHotelQuote,links,unitFor,costs,money,range,dateLabel,keyFor,nights,today,shift} from './planner.mjs'
export function Logo(){return <svg className="logo" viewBox="-330 -330 660 660" aria-hidden="true">
 <circle r="275" fill="none" stroke="#f1ca8d" strokeWidth="26" strokeDasharray="1515 213" transform="rotate(-25)"/>
 {[0,90,180,270].map(a=><path d="M0 -240V-313" key={a} transform={'rotate('+a+')'} stroke="#f1ca8d" strokeWidth="25"/>)}
 <g transform="rotate(42)"><path d="M-6 -302 Q0 -318 6 -302 L160 126 Q167 144 150 136 L9 72 Q0 68 -9 72 L-150 136 Q-167 144 -160 126Z" fill="#fffaf0"/><path d="M0 -310Q3 -310 6 -302L160 126Q167 144 150 136L9 72Q4 70 0 70Z" fill="#e6c485"/></g>
</svg>}
export function Link({href,children,className}){
 try{
  const url=new URL(href)
  if(url.protocol!=='https:'||url.username||url.password||obsoleteWegoLink(url))return null
 }catch{return null}
 return <a className={className} href={href} target="_blank" rel="noreferrer noopener">{children}<ArrowUpRight/></a>
}
export function Sheet({title,titleAction,close,children,wide}){
 const ref=useRef()
 useEffect(()=>{const el=ref.current;el.showModal();const focus=el.querySelector('[data-focus]');focus?.focus();return()=>el.close()},[])
 return <dialog ref={ref} className={wide?'wide':''} aria-label={title} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}>
  <article><div className="sheetTitle between"><h2 tabIndex={titleAction?-1:undefined} data-focus={titleAction?true:undefined}>{title}</h2>{titleAction}<button className="circle" aria-label="Close" onClick={close}><X/></button></div>{children}</article>
 </dialog>
}
const normalize=t=>t.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
export function Picker({from,select,origin}){
 const [term,set]=useState(''),s=normalize(term.trim())
 const match=text=>{const t=normalize(text);return t===s?1:t.startsWith(s)?2:t.includes(s)?3:Infinity}
 const rank=p=>p.id.toLowerCase()===s?0:Math.min(match(p.name),match(p.id)+1,match(p.name+' '+p.id))
 const city=(p,key)=>({title:p.name,sub:p.country,airport:p,key,score:from?Math.min(rank(p),match(p.country)+1):rank(p)})
 const blocked=!from&&s&&s===origin?.toLowerCase()
 const choices=blocked?[]:from?airports.map(p=>city(p)):names.flatMap(key=>{
  const ports=(gateways[key]||[]).filter(p=>p.id!==origin)
  const airport=ports[0]
  const score=Math.min(match(key),airport&&!airport.via?match(airport.country):Infinity)
  const sub=!airport?'Research only':airport.via?'Via '+airport.name+', '+airport.country:ports.map(p=>p.name).join(' · ')
  const country={title:key,sub,airport,key,score}
  if(!s||score===1)return [country]
  // Matching an airport must choose that exact city, even when it is not
  // the country's first gateway. Cross-border options belong under their destination.
  const matches=ports.filter(p=>!p.via&&Number.isFinite(rank(p))).map(p=>city(p,key))
  return matches.length&&matches.some(c=>c.score<=score)?matches:[country]
 })
 const found=choices.filter(c=>Number.isFinite(c.score)).sort((a,b)=>a.score-b.score||a.title.localeCompare(b.title))
 const choose=c=>from?select(c.airport):select(c.key,c.airport)
 return <>
 <label className="searchBox"><MagnifyingGlass/><input autoComplete="off" data-focus placeholder={from?'City or airport code':'Country, city or airport'} aria-label="Filter places" value={term} onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&found.length){e.preventDefault();choose(found[0])}}}/></label>
 <div className="picker">
 {!s&&from&&<div className="chips">{['CCU','DXB','AUH','DEL','BLR'].map(id=><button key={id} onClick={()=>select(airports.find(p=>p.id===id))}>{id}</button>)}</div>}
 {found.map(c=><button type="button" className="listRow" key={c.key+'-'+c.airport?.id} onClick={()=>choose(c)}><i className="pickerFlag">{countryIdentity(from?c.airport:c.key).flag||<MapPin/>}</i><span>{c.title}<small>{c.sub}</small></span><b>{c.airport?.id}</b></button>)}
 {!found.length&&<p>{blocked?'Choose a different airport from your departure.':'Try another spelling or a nearby gateway.'}</p>}
 </div></>
}
export {Profile} from './profile.jsx'
export {Form,Cards} from './discovery.jsx'
import {entryOffice} from '../entry-office.mjs'
import {countryIdentity} from './map-countries.mjs'
import {FlightBoard} from './flight-offers.jsx'
import {flightLink,obsoleteWegoLink} from './flight-offers.mjs'
import {CountryName,Fly,Hero,Things,Checking,Stays,Cover,RouteDetails} from './discovery.jsx'
export function Sources({items}){
 if(!items?.length)return null
 return <details className="disclose"><summary>Research sources ({items.length})</summary>
 {items.map((s,i)=><Link key={i} href={s.url}>{s.title||s.url}</Link>)}</details>
}
export function Connections({providers,desktop,wego,onConnect}){
 return <div className="connections">
 <p>Connect Wego with your browser to check flights and hotels for the places you select. Wego receives dates, airports, destination coordinates, market, party size and currency. A shortlist checks up to eight destinations.</p>
 <button className={wego?'secondary':'primary'} onClick={onConnect}>{wego?'Disconnect Wego':'Sign in with Wego'}<ArrowUpRight/></button>
 <small>Separate from ChatGPT. Some services require partner approval and may charge for searches.</small>
 {providers.map(p=><div key={p.id}><div className="between"><b>{p.name}</b><small className={p.configured?'good':''}>{p.configured?'Connected':['google','wego'].includes(p.id)?'Public flight search':p.id==='skyscanner'?'Open regional search':'Search link only'}</small></div><small>{p.configured?p.note:({
  wego:'Flights can check Wego without signing in. Sign in for partner fares and hotel checks in Explore.',
  google:'Flights can check one date at a time. Connect SerpApi for seller details and flexible Google scans.',
  skyscanner:'Skyscanner opens a regional search with your nearby airport choices. Automatic fares require Skyscanner partner access.'
 }[p.id]||p.note)}</small></div>)}
 <p>{desktop?'Manage optional connections in Trips → Travel Partners… (⌘,). Credentials stay in macOS Keychain.':'The local server reads optional travel service settings on startup. See explorer/PROVIDERS.md for setup.'}</p>
 <small>ChatGPT can research public prices separately. Always confirm dates, occupancy, taxes and fees on the booking site.</small>
 </div>
}

export function Budget({q,d,update,showEntry}){
 const c=costs(d,q)
 return <div className="costBox">
  <div className="between"><span>{c.count?c.caption:"Trip costs"}<small>{q.currency} · Whole group</small></span><strong>{c.amount}</strong></div>
  {!c.count&&d.note&&<small>{d.note}</small>}
  {c.complete&&q.budget>0&&<small>{money(Math.abs(q.budget-c.total),q)} {c.total<=q.budget?'under':'over'} budget</small>}
  {c.total>0&&<div className="breakdown">{c.rows.map((r,i)=>r.total>0&&<i key={r.key} data-cost={r.key} style={{width:100*r.total/c.total+'%'}} title={r.title+' · '+money(r.total,q)}/>)}</div>}
  {(!!c.count||d.researchedAt||d.why)&&c.rows.map(r=><div className="costRow" key={r.key}>
   <div className="between"><b><i className="swatch" data-cost={r.key}/>{r.title}</b>{r.total==null?(r.key==='visa'?<button className="textLink" onClick={showEntry}>{d.visaFee?d.visaFee.currency+' '+d.visaFee.amount+' / adult':'Check entry'}<CaretRight/></button>:<span className="noQuote">{['flight','hotel'].includes(r.key)?'No quote':'Unpriced'}</span>):<span>{r.estimate?'≈ ':''}{money(r.total,q)}</span>}</div>
   {r.source&&<small><Link href={r.key==='flight'?flightLink(r.source,links(d,q).filter(l=>l.kind==='flight')):r.source.url}>{r.estimate?'Research estimate':r.source.provider+' · '+(r.source.sourceType==='web'?'Web reference':'Price check')}</Link> {r.source.note}</small>}
   {r.manual&&<small>Entered by you{r.factor>1?' · '+money(+d.entered[r.key],q)+' × '+r.factor:''}</small>}
  </div>)}
  <small>{q.adults} adult{q.adults===1?'':'s'} · {Math.ceil(q.adults/2)} room{q.adults>2?'s':''} · {nights(d)} night{nights(d)===1?'':'s'} · {q.currency}</small>
  {c.partial&&<small>Missing costs are excluded from the partial total.</small>}
  <details className="manual"><summary><NotePencil/> Enter your own totals</summary>
  <p>Enter totals or individual rates in {q.currency}. Clear a field to restore a sourced price. Daily costs include arrival and departure.</p>
  {c.rows.map(r=>{
   const [label,multiplier]=unitFor(r.key,d,q)
   return <div className="manualRate" key={r.key}>
    <div><label htmlFor={'manual-'+r.key}>{r.title}</label>
    <select aria-label={r.title+' unit'} value={d.perUnit?.[r.key]?'unit':'group'} onChange={e=>update({...d,perUnit:{...d.perUnit,[r.key]:e.target.value==='unit'}})}>
     <option value="group">Group total</option>
     <option value="unit">{label} × {multiplier}</option>
    </select></div>
    <input autoComplete="off" id={'manual-'+r.key} aria-label={r.title+' amount'} type="number" min="0" step="any" placeholder="—" value={d.entered?.[r.key]??''} onChange={e=>{const v=e.target.value;if(v===''||+v>=0&&+v<=1e9)update({...d,entered:{...d.entered,[r.key]:v}})}}/>
   </div>
  })}
  </details>
 </div>
}
function StaysAndSources({q,d}){
 const matches=links(d,q).filter(l=>l.kind==='hotel')
 const multi=d.route?.bases?.length>1
 const hotels=(d.quotes||[]).filter(v=>v.kind==='hotel'&&eligibleHotelQuote({...v,subtotal:false},d,q))
 return <>
 <div className="offers">
  <b><Buildings/>{multi?'Stays along the route':'Hotels'}</b>
  {!multi&&<Stays d={{...d,quotes:hotels}} q={q}/>}
  {hotels.map(offer=><div key={offer.id}>
   <Link href={offer.url}>{offer.provider} · {money(offer.total,q)} {offer.subtotal?'subtotal':''}</Link>
   <small>{offer.title} · {new Date(offer.checkedAt).toLocaleString()} · {offer.note}</small>
  </div>)}
  {multi?d.route.bases.map(base=><div key={base.start}>
    <b>{base.name}</b><small>{range(base)} · {nights(base)} {nights(base)===1?'night':'nights'}</small>
    <div className="chips">{matches.filter(l=>l.city===base.name&&l.start===base.start).map(l=><Link key={l.name} href={l.url}>{l.name}</Link>)}</div>
   </div>):<div className="chips">{matches.map(l=><Link key={l.name} href={l.url}>{l.name}</Link>)}</div>}
 </div>
 {!!d.sourcesStatus?.length&&<details className="disclose"><summary>Price search coverage</summary>{d.sourcesStatus.map((v,i)=><p key={i}>{v.name} {v.kind} · {v.status}<small>{v.note}</small></p>)}</details>}
 </>
}
function Entry({d,q,open,run,locked,canPlan}){
 const office=entryOffice(d.country)
 const profile=!!q.passport&&!!q.residence
 const sourced=!!(profile&&d.visaUrl&&d.visa&&(!d.entryStatus||d.entryStatus==='sourced'))
 const fee=costs(d,q).rows.find(r=>r.key==='visa')
 const direct=profile&&d.visaFee
 return <div className="entrySheet">
  <div className="between"><h3>Entry to {d.country}</h3><button className="textLink" onClick={()=>open('profile')}>Edit profile</button></div>
  <dl className="documents">
   <div><dt>Passport</dt><dd>{q.passport?<CountryName d={q.passport}/>: 'Add country'}</dd></div>
   <div><dt>Residence</dt><dd>{q.residence?<CountryName d={q.residence}/>: 'Add country'}</dd></div>
   <div><dt>Stay incl. arrival</dt><dd>{nights(d)+1} days</dd></div>
  </dl>
  <article className="admission">
   <h4>{sourced?'Entry guidance':profile?'Entry needs confirmation':'Add your travel documents'}</h4>
   <p>{profile?(d.visa||'Check which entry route applies to your dates and residence status.'):
    'Choose your passport and residence countries to check entry rules. Keep document numbers private.'}</p>
   {profile&&d.visaUrl&&<Link href={d.visaUrl}>Read the government source</Link>}
   {office&&office.url!==d.visaUrl&&<Link href={office.url}>{office.title}</Link>}
  </article>
  {profile&&<div className="feeLine">
   <div className="between"><h4>Visa fees</h4><b>{fee.total!=null?money(fee.total,q):direct?direct.currency+' '+direct.amount+' / adult':'Unconfirmed'}</b></div>
   {fee.total!=null?<small>{fee.manual?'Your entry':'Group estimate'} · {q.adults} adult{q.adults>1?'s':''}{fee.source?.note?' · '+fee.source.note:''}</small>:direct?<small>{direct.note} The fee is excluded until the exchange rate is confirmed.</small>:<small>An unconfirmed fee is excluded from the total. It may still be payable.</small>}
   {(fee.source?.url||(!fee.manual&&direct?.url))&&<Link href={fee.source?.url||direct.url}>Fee source</Link>}
  </div>}
  {profile?<><button className="primary" disabled={locked} onClick={()=>run('entry')}><OpenAiLogo/>{canPlan?'Check entry rules':'Sign in to check entry'}<ArrowRight/></button>
    <small>One focused ChatGPT request for your travel dates. Confirm eligibility, permit validity and fees with the issuing authority before you book.</small></>:
   <button className="primary" onClick={()=>open('profile')}><Passport/>Add passport and residence</button>}
 </div>
}
function Itinerary({q,d,run,locked}){
 const hasPlan=!!d.days?.length
 return <div className="schedule">
  <div className="between"><h3>{hasPlan&&d.planKind==='outline'?'Suggested outline':'Your itinerary'}</h3><small>{nights(d)+1} days · {nights(d)} nights</small></div>
  <RouteDetails {...{d,q}}/>
  {d.planNote&&<p>{d.planNote}</p>}
  {d.days?.map(day=>{
   const from=nights({start:d.start,end:day.date})+1,until=nights({start:d.start,end:day.end})+1
   return <article key={day.date} className="dayPlan">
    <div className="between"><span>{from===until?'Day '+from:'Days '+from+'–'+until}</span>
      <small>{dateLabel(day.date)}{day.date!==day.end?' – '+dateLabel(day.end):''}</small></div>
    <h4>{day.title}</h4>
    {day.activities.map((s,i)=><p key={i}>{s}</p>)}
    <div className="chips">{!!day.places.length&&day.date!==d.start&&(!day.base||day.base===d.name)&&<Fly d={d} walk places={day.places}/>}{day.places.map((p,i)=><Link key={i} href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([p,day.base||d.name,d.country].join(', '))}><MapPin/>{p}</Link>)}</div>
    <Sources items={day.sources}/>
   </article>
  })}
  {!hasPlan&&<p>{locked?'Your schedule will appear here when research finishes.':'Plan your stay with named stops and links to places on the map.'}</p>}
  <button className={hasPlan?'secondary':'primary'} disabled={locked} onClick={()=>run('itinerary')}><OpenAiLogo/>{hasPlan?'Rebuild itinerary':'Create itinerary'}<ArrowRight/></button>
 </div>
}
export function Details({q,d,exploreFlights,onConnect,back,keep,isKept,update,open,refresh,online,run,options,switchTo,broader,canPlan,hasList,status={},stop,auto,setAuto,busy,initialTab='Costs',onTab,fromSaved=false}){
 const [tab,set]=useState(initialTab)
 const tabs=useRef(null)
 const c=costs(d,q)
 const locked=!!(status.research||status.scheduled||busy)
 const hasPlan=!!d.days?.length
 const researched=d.researchedAt||d.why||hasPlan
 const changeTab=name=>{
  set(name)
  onTab?.(name)
  const node=tabs.current, panel=node?.closest('.panel')
  if(node&&node.getBoundingClientRect().top<=(window.innerWidth>820?panel?.getBoundingClientRect().top||0:0)+12)node.scrollIntoView?.({block:'start'})
 }
 const hints={
  Itinerary:hasPlan?(d.planKind==='outline'?'Outline ready':'Itinerary ready'):'Plan your days',
  Entry:q.passport&&q.residence?(d.visaUrl&&d.entryStatus!=='check'?'Entry guidance':'Check entry'):'Add passport'
 }
 const research=(status.research||busy)?null:<div className="researchAction">
  <button className={researched?'secondary':'primary'} onClick={()=>run('prices')}><OpenAiLogo/>{canPlan?(researched?'Research prices & update trip':'Research prices, entry & itinerary'):'Sign in to research trip'}<ArrowRight/></button>
  {!researched&&<small>One ChatGPT request for costs, local advice and a plan for your dates.</small>}
 </div>
 return <section className="stack fade detailsPage">
 <div className="between readerTools"><button className="textLink" onClick={back}><ArrowLeft/>{fromSaved?'Saved trips':hasList?'Shortlist':'Edit search'}</button>
  <div className="inline"><button className="textLink" onClick={()=>open('profile')}>Edit preferences</button>
   <button title="Copy trip" aria-label="Copy trip" onClick={()=>open('copy')}><CopySimple/></button>
   <button title="Save trip" aria-label="Save trip" onClick={()=>keep(d)}><BookmarkSimple weight={isKept(d)?'fill':'regular'}/></button></div></div>
 <Hero {...{d,q,open}}/>
 <div className="tripFacts"><span><CalendarBlank/>{range(d)}</span><span>{nights(d)} nights</span><span><Users/>{q.adults} adult{q.adults>1?'s':''}</span></div>
 <Checking {...{status,stop,auto,setAuto}}/>
 {options?.length>1&&<select className="chooseCity" aria-label="Gateway city" value={d.id} onChange={e=>switchTo(options.find(v=>v.id===e.target.value))}>{options.map(p=><option value={p.id} key={p.id}>{p.name} · {p.id}</option>)}</select>}
 {q.timing&&d.atlas&&<small>Using the middle of your departure window. Compare cities to check other dates.</small>}
 {d.via&&<p>Gateway in {d.country}. Prices and entry checks cover {d.name} only. Research the final destination for cross-border travel.</p>}
 <div className="tabs" role="group" aria-label="Trip sections" ref={tabs}>
  {['Costs','Travel guide','Itinerary','Entry'].map(k=><button aria-pressed={k===tab} title={hints[k]} aria-label={hints[k]?k+' · '+hints[k]:k} key={k} onClick={()=>changeTab(k)}>{k}</button>)}
 </div>
 <div className="tabBody" key={tab}>
 {tab==='Costs'&&<>
 {!c.count&&!researched&&research}
 <FlightBoard {...{q,d,exploreFlights,open,refresh,online,onConnect,status,update,Link}}/>
 <Budget {...{q,d,update,showEntry:()=>changeTab('Entry')}}/>
 <StaysAndSources {...{q,d}}/>
 {!!c.count&&d.note&&<small>{d.note}</small>}
 {(!!c.count||researched)&&research}
 </>}
 {tab==='Travel guide'&&<>
 {d.why&&<article className="localStory"><h3>Why go</h3><p>{d.why}</p></article>}
 <Things d={d}/>
 {[[AirplaneTilt,'From '+(q.originName||q.origin)+(d.distanceKm>0?' · '+d.distanceKm.toLocaleString()+' km straight line':''),d.routeReason],[Sun,'Weather',d.weather],[Train,'Getting around',d.transfers],[Compass,'What to consider',d.tradeoff]].map(([Icon,label,value])=>value&&<div className="fact" key={label}><b><Icon/>{label}</b><p>{value}</p></div>)}
 {!researched&&<p>Research this place for weather, transport and local highlights.</p>}
 {research}</>}
 {tab==='Itinerary'&&<Itinerary {...{d,q,run,locked}}/>}
 {tab==='Entry'&&<Entry {...{d,q,run,locked,canPlan,open}}/>}
 <Sources items={d.sources}/>
 {broader&&<button className="secondary" disabled={locked} onClick={broader}><GlobeHemisphereEast/>Compare cities in {d.via?d.atlas:d.country}</button>}
 </div>
 </section>
}
export function Compare({items,q,select}){
 const rows=items.map(d=>({d,c:costs(d,q)}))
 const priced=rows.some(({c})=>c.count)
 const labels=new Map(rows.flatMap(({c})=>c.rows.map(r=>[r.key,r.title])))
 return <div className="tableWrap"><table><thead><tr><th>{q.origin} · {q.adults} adult{q.adults===1?'':'s'}</th>{rows.map(({d})=><th key={keyFor(d,q)}><div className="compPhoto"><Cover d={d}/></div><CountryName d={d}/><button onClick={()=>select(d)}>{d.name} <ArrowUpRight/></button><small>{range(d)}</small></th>)}</tr></thead><tbody>
 {priced?<>{[...labels].map(([key,label])=><tr key={key}><th>{label}</th>{rows.map(({c,d})=>{let r=c.rows.find(v=>v.key===key);return <td key={keyFor(d,q)}>{r?.total==null?'—':(r.estimate?'≈ ':'')+money(r.total,q)+(r.manual?' *':'')}</td>})}</tr>)}
 <tr className="totals"><th>Group costs</th>{rows.map(({c,d})=><td key={keyFor(d,q)}>{c.amount}<small>{c.caption}</small>{c.complete&&q.budget>0&&<small>{money(Math.abs(c.total-q.budget),q)} {c.total>q.budget?'over':'under'} budget</small>}</td>)}</tr>
 </>:<tr><th>Group costs</th><td colSpan={rows.length}>No prices verified. Select a destination above to research costs or check flights and hotels.</td></tr>}
 {Object.entries({routeReason:'From '+q.origin,why:'Why go',tradeoff:'Trade-off',weather:'Weather',visa:'Entry',transfers:'Transport'}).map(([k,z])=><tr key={k}><th>{z}</th>{rows.map(({d})=><td key={keyFor(d,q)}>{d[k]||'—'}</td>)}</tr>)}
 </tbody></table>{priced&&<p>≈ Research estimate &nbsp; · &nbsp; * Entered by you &nbsp; · &nbsp; — Unknown</p>}</div>
}
