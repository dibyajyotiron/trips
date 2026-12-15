import React,{useState,useEffect} from 'react'
import {ArrowRight,ArrowLeft,ArrowUpRight,CalendarBlank,CaretDown,CaretRight,CaretLeft,Users,Wallet,Compass,SlidersHorizontal,OpenAiLogo,AirplaneTilt,Check,BookmarkSimple,GlobeHemisphereEast,ArrowsClockwise,Scales,MapPin,Images,Buildings,SunHorizon,Clock,X,PersonSimpleWalk,Mountains,IdentificationCard,Globe,Shuffle,MapTrifold} from '@phosphor-icons/react'
import {countryIdentity} from './map-countries.mjs'
import {resolveCountry} from './countries.mjs'
import {InterestIcon} from './profile.jsx'
import {timingLabel,durationLabel} from './dates.mjs'
import {costs,range,nights,money,links,planUsageURL} from './planner.mjs'
import {review} from './journey.mjs'
import {Photo} from './photography.jsx'

export const canFly=()=>!!window.webkit?.messageHandlers?.tripsFlyover
export function Fly({d,walk=false,places}){
 if(!canFly())return null
 const {lat,lng,name,country}=d
 if(walk){
  const sights=(places||d.sights||[]).filter(p=>typeof p==='string'&&p.trim()&&p.length<=96&&!/[<>@]|https?:/i.test(p)).slice(0,2)
  return <button type="button" title="Find nearby walks in Apple Maps using the destination and up to two named sights" className="walkLaunch" onClick={()=>window.webkit.messageHandlers.tripsFlyover.postMessage({lat,lng,name,country,mode:'walk',...(sights.length?{sights}:{})})}><PersonSimpleWalk/>{places?'Walk here':'3D walk'}</button>
 }
 return <button type="button" className="mapLaunch" title="Explore in Apple Maps. Detail varies by city." onClick={()=>window.webkit.messageHandlers.tripsFlyover.postMessage({lat,lng,name,country})}><Mountains/>City view</button>
}
export function ResearchToggle({auto,setAuto}){
 return <button type="button" className="checkSwitch" role="switch" aria-checked={auto} onClick={()=>setAuto(!auto)}><i/>Auto-research map picks</button>
}
export function Brief({q,submit,planEnabled,recent,area}){
 const [copied,setCopied]=useState('')
 const focus=area?['Focus on '+area+'.']:[]
 const lines=[...focus,...review(q,recent)]
 const share={...q,passport:'',residence:'',notes:'',avoid:'',usePersonalContext:false,personalContext:''}
 const text=[...focus,...review(share)].join('\n\n')
 async function copy(){
  try{await navigator.clipboard.writeText(text);setCopied('done')}
  catch{setCopied('manual')}
 }
 return <section className="stack brief">
  {lines.map((line,i)=><p key={i}>{line}</p>)}
  <small>Trips sends these details to ChatGPT as structured fields. Prices and visa rules need sources. Image searches use place names and approximate destination coordinates.</small>
  <button className="primary" onClick={submit}><OpenAiLogo/>{planEnabled?'Start research':'Sign in and research'}<ArrowRight/></button>
  <details open={copied==='manual'||undefined}>
   <summary>Preview shareable brief</summary>
   <textarea rows={6} readOnly spellCheck={false} autoComplete="off" aria-label="Travel brief to copy" onFocus={e=>e.target.select()} value={text}/>
  </details>
  <small>Copying excludes passport and residence details, notes, personal context and recent suggestions. Other apps, clipboard history or synced devices may keep an unencrypted copy.</small>
  <button className="secondary" onClick={copy}>{copied==='done'?'Copied':'Copy travel brief'}</button>
  {copied==='manual'&&<small role="status">Clipboard access unavailable. Select and copy the preview manually.</small>}
 </section>
}
export function Form({q,change,open,submit,origin,planEnabled,pick,clear,busy,auto,setAuto,seen=[],forget}){
 const bind=(k,num=false)=>({value:q[k],onChange:e=>change({[k]:num&&e.target.value!==''?Number(e.target.value):e.target.value})})
 const profile=q.passport&&q.residence
 const shortProfile=(resolveCountry(q.passport||'')?.code||'')+' · '+(resolveCountry(q.residence||'')?.code||'')
 return <form autoComplete="off" className="searchForm fade" onSubmit={e=>{e.preventDefault();submit()}}>
 <div className="intro">
 <h1>{pick?'Explore ': 'Where to '}<em>{pick||'next?'}</em></h1>
 <p>{pick?'Compare cities and find a route that fits.':'Set your dates or choose a country on the globe.'}</p>
 </div>
 {pick&&<button type="button" className="textLink" onClick={clear}><X/> Search everywhere</button>}
 <div className="routePanel">
  <div className="tripLine">
   <button type="button" onClick={()=>open('origin')}><AirplaneTilt/><span>Flying from<strong>{origin.name} <small>{q.origin}</small></strong></span><CaretDown/></button>
   <label><Users/><span>Travellers<select aria-label="Adults" {...bind('adults',true)}>{[1,2,3,4,5,6,7,8].map(n=><option key={n} value={n}>{n} adult{n>1?'s':''}</option>)}</select></span><CaretDown/></label>
  </div>
  <button type="button" className="whenLine" onClick={()=>open('dates')} aria-label="Travel dates and duration"><CalendarBlank/><span>{q.timing?'Departure window':'Travel dates'}<strong>{timingLabel(q)}</strong></span><b>{durationLabel(q)}</b><CaretRight/></button>
  <div className="tripLine">
   <div className="purse"><Wallet/><span>Group budget<strong><input aria-label="Total budget" type="number" step="any" min="0" max="1000000000" placeholder="Any" {...bind('budget')}/><select aria-label="Currency" {...bind('currency')}>{['AED','INR','USD','EUR'].map(c=><option key={c}>{c}</option>)}</select><CaretDown/></strong></span></div>
   <button className="preference" type="button" onClick={()=>open('profile')}><IdentificationCard/><span>{profile?'Passport · Residence':'Visa & preferences'}<strong title={profile?q.passport+' passport · '+q.residence+' resident':''}>{profile?<><span className="profileFull">{q.passport+' passport · '+q.residence+' resident'}</span><span className="countryPair">{shortProfile}</span></>:'Add countries'}</strong></span><CaretRight/></button>
  </div>
 </div>
 <div className="intent">
  <div className="between"><label htmlFor="wish">What’s your kind of trip?</label><button type="button" className="textLink" onClick={()=>open('profile')}><SlidersHorizontal/>{q.interests.length?'Edit interests':'Preferences'}</button></div>
  <textarea spellCheck={false} id="wish" rows="2" {...bind('notes')} maxLength={1000} placeholder="A quiet cove by day, live jazz after dark…"/>
  <button className="taste" type="button" onClick={()=>open('profile')}>
  {(q.interests.length?q.interests.slice(0,3):[q.style,q.pace,q.weather==='Any'?'Add interests':q.weather]).map((v,i)=><span key={i}>{q.interests.length?<InterestIcon name={v}/>:i===0?<Buildings/>:i===1?<Clock/>:<SunHorizon/>}{v}</span>)}
  {q.interests.length>3&&<span>+{q.interests.length-3}</span>}
  </button>
 </div>
 {q.usePersonalContext&&q.personalContext?.trim()&&<button type="button" className="textLink contextIndicator" onClick={()=>open('brief')}><Check/>Personal context included · Review</button>}
 <div className="launch">
 <button disabled={busy} className="primary" type="submit"><OpenAiLogo/>{pick?'Compare cities with ChatGPT':'Find destinations'}<ArrowRight/></button>
 <div className="caption"><button type="button" onClick={()=>open('country')}><GlobeHemisphereEast/>Browse destinations</button><button type="button" onClick={()=>open('brief')}>Review AI brief <ArrowUpRight/></button></div>
 {planEnabled?<ResearchToggle {...{auto,setAuto}}/>:<small>Uses your ChatGPT plan when you sign in.</small>}
 {!!seen.length&&!pick&&<div className="memoryLine"><span>Favour new places · {seen.length} seen</span><button type="button" onClick={forget}>Reset history</button></div>}
 </div>
 </form>
}
export function Cover({d}){
 return <Photo id={d.id} name={d.name} country={d.country} lat={d.lat} lng={d.lng}/>
}
export function CountryName({d}){
 const {name,flag}=countryIdentity(d)
 return <span className="countryName">{flag&&<span aria-hidden="true">{flag}</span>}{name}</span>
}
export function Cards({items,q,choose,keep,isKept,openCompare,back,again,spotlight,area,alternatives,busy}){
 const [order,setOrder]=useState('fit')
 const sorted=order==='fit'?items:[...items].sort((a,b)=>order==='distance'?(a.distanceKm??Infinity)-(b.distanceKm??Infinity):costs(b,q).count-costs(a,q).count)
 return <section className="stack fade shortlist">
 <div className="between readerTools"><button className="textLink" onClick={back}><ArrowLeft/>Edit search</button>{items.length>1&&<button className="textLink" onClick={openCompare}><Scales/>Compare trips</button>}</div>
 <div className="listTitle"><h2>{area?'Around '+area:'From '+(q.originName||q.origin)}</h2><p>{q.origin} · {timingLabel(q)} · {durationLabel(q)}</p></div>
 <div className="sortLine">
 <select value={order} aria-label="Sort destinations" onChange={e=>setOrder(e.target.value)}>
  <option value="fit">Best match</option>
  {items.some(d=>d.distanceKm>0)&&<option value="distance">Nearest first</option>}
  <option value="coverage">Most prices found</option>
 </select>
 {!area&&<button className="findMore" title="Exclude countries suggested in the last seven days" disabled={busy} onClick={alternatives}><Shuffle/>New countries</button>}
 </div>
 {sorted.map(d=>{
  const c=costs(d,q)
  return <div className="candidate" key={d.id} onMouseEnter={()=>spotlight(d)} onMouseLeave={()=>spotlight(null)} onFocus={()=>spotlight(d)} onBlur={()=>spotlight(null)}>
   <div className="postcard">
    <Cover d={d}/>
    <button className="cardOpen" onClick={()=>choose(d)}><CountryName d={d}/><h3>{d.name}</h3></button>
    <button className="keepPlace" aria-label={'Save '+d.name} onClick={()=>keep(d)}><BookmarkSimple weight={isKept(d)?'fill':'regular'}/></button>
   </div>
   <button className="cardBody" onClick={()=>choose(d)}>
    <div className="flightMeta"><span>{q.origin} → {d.id}</span>{range(d)}{d.distanceKm>0&&<span title="Approximate one-way distance in a straight line">{d.distanceKm.toLocaleString()} km</span>}</div>
    <p>{d.why}</p>
    {d.routeReason&&<small className="routeNote"><AirplaneTilt/>{d.routeReason}</small>}
    <div className="between tally"><div><small>{c.count?c.caption:'Trip costs'}</small><b>{c.count?c.amount:'Check prices'}</b></div><span>{d.days?.length?'View trip':'Explore'} <CaretRight/></span></div>
   </button>
  </div>
 })}
 <button className="secondary" disabled={busy} onClick={again}><ArrowsClockwise/>Research again</button>
 {!area&&<small className="historyHint">New countries excludes up to 24 recent suggestions. Research again allows a returning favourite if it still fits.</small>}</section>
}
function locationHref(name,d){
 return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([name,d.name,d.country].join(', '))
}
export function Things({d}){
 if(!d.sights?.length)return null
 return <div className="sightGrid">{d.sights.map(v=><div key={v}>
  <Photo kind="sight" name={v} lat={d.lat} lng={d.lng} country={d.country}/>
  <a href={locationHref(v,d)} target="_blank" rel="noreferrer"><MapPin/> {v} <ArrowUpRight/></a>
 </div>)}</div>
}
function Property({d,quote}){
 const [picture,setPicture]=useState(null)
 return <div className={'propertyView '+(picture===false?'unpictured':'')}>
  <Photo kind="hotel" name={quote?.title} quote={quote} country={d.country} lat={d.lat} lng={d.lng} onResult={setPicture}/>
 </div>
}
export function Stays({d,q}){
 const hotel=(d.quotes||[]).find(v=>v.kind==='hotel'&&v.photo)||d.quotes?.find(v=>v.kind==='hotel')
 const target=hotel?.url||links(d,q).find(l=>l.kind==='hotel')?.url
 return <div className="stays">
 <Property d={d} quote={hotel} key={hotel?.id||d.id}/>
 <div><b>{hotel?.title||'Places to stay in '+d.name}</b>
 <small>{hotel?hotel.provider+' · '+money(hotel.total,q)+(hotel.subtotal?' before taxes and fees':' for the stay'):q.style+' · '+Math.ceil(q.adults/2)+' room'+(q.adults>2?'s':'')+' · '+nights(d)+' nights'}</small></div>
 {target&&<a href={target} target="_blank" rel="noreferrer">{hotel?'See offer':'Search hotels'} <ArrowUpRight/></a>}
 </div>
}
export function Gallery({d,q}){
 const [n,set]=useState(0)
 const slides=[{label:d.name,id:d.id,name:d.name,kind:'place'},{label:d.country,name:d.country,kind:'country'},...(d.sights||[]).map(name=>({label:name,name,kind:'sight'}))]
 const count=slides.length, current=slides[n%count]
 const move=step=>set(v=>(v+count+step)%count)
 useEffect(()=>{
  const key=e=>{if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1)}
  window.addEventListener('keydown',key)
  return ()=>window.removeEventListener('keydown',key)
 },[count])
 return <div className="album">
 <div className="scenic">
  <Photo {...current} lat={d.lat} lng={d.lng} country={d.country}/>
  <div className="scenicText"><span className="eyebrow">{String(n%count+1).padStart(2,'0')} / {String(count).padStart(2,'0')}</span><h3>{current.label}</h3></div>
  <button className="roundMove" aria-label="Previous place" onClick={()=>move(-1)}><CaretLeft/></button>
  <button className="roundMove" aria-label="Next place" onClick={()=>move(1)}><CaretRight/></button>
 </div>
 <div className="albumRail">{slides.map((v,i)=><button key={i} aria-pressed={i===n%count} onClick={()=>set(i)}>{v.label}</button>)}</div>
 <div className="albumSummary">
  <div><h4>{d.country} · {range(d)}</h4><p>{d.why||d.weather||'Explore nearby places and plan your stay.'}</p>
  <div className="inline"><Fly d={d} walk/><Fly d={d}/><a className="textLink" href={locationHref(current.label,d)} target="_blank" rel="noreferrer">View on map <ArrowUpRight/></a></div></div>
  <Stays {...{d,q}}/>
 </div>
 </div>
}
export function Hero({d,q,open}){
 return <div className="landscape">
  <div className="heroBlock">
   <Cover d={d}/>
   <div className="heroType">
    <div className="destinationHead"><CountryName d={d}/><span className="airCode">{q.origin} → {d.id}</span></div>
    <h2>{d.name}</h2>
    <div className="inline">
     <button type="button" onClick={()=>open('gallery')}><Images/>Photos</button>
     <Fly d={d}/><Fly d={d} walk/>
    </div>
   </div>
  </div>
 </div>
}
export function Checking({status,stop,mode,auto,setAuto}){
 const {scheduled,research,prices,error,providerError}=status
 if(!scheduled&&!research&&!prices&&!error&&!providerError)return null
 return <div className="checking" role="status">
 {(research||scheduled||prices)&&<div className="between"><div className="inline"><div className="orbitIcon"/><div>
 <b>{research?'Researching your trip':scheduled?'Preparing research':'Checking partner rates'}</b>
 <small>{scheduled||research?'ChatGPT · Routes, costs, entry and itinerary':'Round trip and full stay'}</small></div></div>
 <button aria-label="Cancel price check" className="circle" onClick={stop}><X/></button></div>}
 {(error||providerError)&&<small className="alertText">{error||providerError}</small>}
 {error&&status.planLimit&&<a className="textLink" href={planUsageURL} target="_blank" rel="noopener noreferrer">ChatGPT plan usage <ArrowUpRight/></a>}
 {(research||scheduled)&&auto&&<ResearchToggle {...{auto,setAuto}}/>}
 </div>
}
