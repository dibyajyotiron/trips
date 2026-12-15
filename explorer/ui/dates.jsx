import React,{useLayoutEffect,useState,useRef,useEffect,useId} from 'react'
import {CaretLeft,CaretRight,Plus,Minus,CalendarBlank,ArrowsOutLineHorizontal} from '@phosphor-icons/react'
import {today,range,shift,nights} from './planner.mjs'
import {limits,plural,validDay,monthOf,monthShort,monthLong,dayLong,moveMonth,addMonths,monthRange,calendarGrid,exactTrip,flexibleTrip,initialDuration,selectRange,durationLabel} from './dates.mjs'
import './dates.css'

const week=['Mo','Tu','We','Th','Fr','Sa','Su']
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const asNumber=e=>e.target.value===''?'':Number(e.target.value)
const later=(a,b)=>a>b?a:b
const lastMonth='9997-12'
const isCompact=()=>window.innerWidth<720
const units=Object.keys(limits)
const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}

function Arrow({next=false,disabled,move,label='month'}){
 return <button type="button" className="dtArrow" aria-label={(next?'Next ':'Previous ')+label} disabled={disabled} onClick={()=>move(next?1:-1)}>
 {next?<CaretRight/>:<CaretLeft/>}
 </button>
}

function Calendar({exact,setExact,page,view,now}){
 const [compact,setCompact]=useState(isCompact)
 const [hover,preview]=useState('')
 const [cursor,setCursor]=useState(exact.start)
 const root=useRef(null),pendingFocus=useRef(null),touch=useRef(null)
 useEffect(()=>{
  const listener=()=>setCompact(isCompact())
  window.addEventListener('resize',listener)
  return ()=>window.removeEventListener('resize',listener)
 },[])
 useLayoutEffect(()=>{
  if(pendingFocus.current){
   root.current?.querySelector('[data-iso="'+pendingFocus.current+'"]')?.focus({preventScroll:true})
   pendingFocus.current=null
  }
 })
 const {start,end}=exact
 const pages=compact?[page]:[page,moveMonth(page,1)]
 const first=monthOf(now),last=moveMonth(lastMonth,1-pages.length)
 const visible=d=>d>=now&&pages.includes(monthOf(d))
 const tabbable=visible(cursor)?cursor:visible(start)?start:later(page+'-01',now)
 const potential=start&&!end&&hover>start&&nights({start,end:hover})<=366?hover:''
 const through=end||potential
 function turn(delta){
  const target=moveMonth(page,delta)
  if(target>=first&&target<=last){preview('');view(target)}
 }
 function navigate(e,d){
  let target
  if(Object.hasOwn(offset,e.key))target=shift(d,offset[e.key])
  else if(e.key==='PageUp'||e.key==='PageDown')target=addMonths(d,(e.key==='PageUp'?-1:1)*(e.shiftKey?12:1))
  else if(e.key==='Home'||e.key==='End')target=shift(d,(e.key==='Home'?0:6)-(new Date(d).getUTCDay()+6)%7)
  else return
  e.preventDefault()
  if(!validDay(target)||monthOf(target)>lastMonth)return
  target=later(target,now)
  const month=monthOf(target)
  if(month<page)view(month)
  else if(month>pages.at(-1))view(moveMonth(month,1-pages.length))
  pendingFocus.current=target;setCursor(target);preview(target)
 }
 function swipe(e){
  const from=touch.current,to=e.changedTouches[0]
  if(!from||!to)return
  const dx=to.clientX-from.clientX,dy=to.clientY-from.clientY
  if(Math.abs(dx)>62&&Math.abs(dy)<36)turn(dx<0?1:-1)
  touch.current=null
 }
 return <div className="dtCalendar" ref={root} onMouseLeave={()=>preview('')}
   onTouchStart={e=>{touch.current=e.touches.length===1?e.touches[0]:null}} onTouchEnd={swipe}>
   <Arrow move={turn} disabled={page<=first}/>
   <div className="dtSpread" key={page} aria-live="polite">
    {pages.map(month=><div key={month} className="dtMonth" role="group" aria-label={monthLong(month)}>
     <div className="dtHeading">{monthLong(month)}</div>
     <div className="dtWeek" aria-hidden="true">{week.map(day=><span key={day}>{day}</span>)}</div>
     <div className="dtGrid">
     {calendarGrid(month).map((date,i)=>{
      if(!date)return <div key={i}/>
      const edge=date===start||date===end
      const between=start&&through&&date>=start&&date<=through
      const state=[between&&'dtSpan',date===start&&'dtFrom',date===through&&'dtTo',edge&&'dtPoint',date===potential&&'dtPreview'].filter(Boolean).join(' ')
      return <div key={date} className={state}>
       <button type="button" aria-label={dayLong(date)} data-iso={date} aria-current={date===now?'date':undefined}
        disabled={date<now} aria-pressed={!!(edge||between&&end)} tabIndex={date===tabbable?0:-1}
        onMouseEnter={()=>{if(start&&!end)preview(date)}} onKeyDown={e=>navigate(e,date)}
        onClick={()=>{
         setCursor(date);preview('')
         setExact({...exact,...selectRange(exact,date)})
        }}>
        {Number(date.slice(-2))}
       </button>
      </div>
     })}
     </div>
    </div>)}
   </div>
   <Arrow next move={turn} disabled={page>=last}/>
 </div>
}

function FlexSteps({value,change}){
 return <div role="group" aria-label="Date flexibility" className="dtFlexSteps">
  {[0,1,3,7,14].map(n=><button type="button" key={n} aria-pressed={value===n} onClick={()=>change(n)}>
    {n?'±'+plural(n,'day'):'Exact dates'}</button>)}
  <label className="dtCustom" title="Custom flexibility in days">
   ± <input type="number" inputMode="numeric" aria-label="Flexible days" min={0} max={365}
       value={value} onChange={e=>change(asNumber(e))} onFocus={e=>e.target.select()}/> {value===1?'day':'days'}
  </label>
 </div>
}

// A quarter of the dial stays open for the stepper. Use a square-root scale
// for days so a short stay still has room for fine adjustments.
function position(t,r){
 const a=(t-.5)*1.5*Math.PI
 return [110+r*Math.sin(a),110-r*Math.cos(a)]
}
function arc(t){
 const [x,y]=position(0,89),[endX,endY]=position(t,89)
 return 'M'+x+' '+y+' A89 89 0 '+(t>2/3?1:0)+' 1 '+endX+' '+endY
}
function Dial({unit,count,change}){
 const id=useId().replace(/:/g,'')
 const max=limits[unit],value=clamp(count||1,1,max)
 const exponent=unit==='days'?2:1
 const pct=Math.pow(value/max,1/exponent)
 const [cx,cy]=position(pct,89)
 const dragging=useRef(null)
 function drag(e){
  const bounds=e.currentTarget.getBoundingClientRect()
  const x=e.clientX-bounds.left-bounds.width/2,y=e.clientY-bounds.top-bounds.height/2
  if(Math.hypot(x,y)<bounds.width*.28)return
  const t=clamp(.5+Math.atan2(x,-y)/(1.5*Math.PI),0,1)
  change(Math.max(1,Math.round(max*Math.pow(t,exponent))))
 }
 function key(e){
  const step={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,Home:1-value,End:max-value}
  if(!Object.hasOwn(step,e.key))return
  e.preventDefault();change(clamp(value+step[e.key],1,max))
 }
 return <div className="dtDial">
  <svg role="slider" tabIndex="0" aria-label="Adjust trip length" aria-valuemin={1} aria-valuemax={max}
   aria-valuenow={value} aria-valuetext={plural(value,unit.slice(0,-1))} viewBox="0 0 220 220"
   onKeyDown={key} onPointerDown={e=>{
    if(!e.isPrimary||e.button!==0)return
    dragging.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);drag(e)
   }} onPointerMove={e=>{if(dragging.current===e.pointerId)drag(e)}}
   onLostPointerCapture={()=>{dragging.current=null}}>
   <defs><linearGradient id={id+'dial'} gradientUnits="userSpaceOnUse" x1="0" y1="1" x2="180" y2="120">
    <stop offset="0%" stopColor="#fff1ce"/><stop offset="100%" stopColor="#d6a464"/>
   </linearGradient></defs>
   <path d={arc(1)} className="dtTrack" stroke="#ffffff13"/>
   <path d={arc(pct)} className="dtTrack" stroke={'url(#'+id+'dial)'}/>
   {Array.from({length:49},(_,i)=>{
    const [x1,y1]=position(i/48,74),[x2,y2]=position(i/48,i%4?71:67)
    return <line key={i} x1={x1} x2={x2} y1={y1} y2={y2} stroke={i/48<=pct?'#f1ca8d':'#bbc5d8'}
     opacity={i%4?.38:.8} strokeWidth={1.2}/>
   })}
   <circle cx={cx} cy={cy} r="12" fill="#ffe4b8" className="dtThumb"/>
   <circle cx={cx} cy={cy} r="4" fill="#8c6639"/>
  </svg>
  <label className="dtCount">
   <input type="number" min="1" max={max} inputMode="numeric" value={count} aria-label="Trip length"
    onFocus={e=>e.target.select()} onChange={e=>change(asNumber(e))}/>
   <span>{count===1?unit.slice(0,-1):unit}</span>
  </label>
  <div className="dtStepper">
   <button type="button" aria-label="Shorter stay" disabled={count===1} onClick={()=>change(Math.max(value-1,1))}><Minus/></button>
   <button type="button" aria-label="Longer stay" disabled={count===max} onClick={()=>change(Math.min(value+1,max))}><Plus/></button>
  </div>
 </div>
}

function Flexible({draft,modify,now}){
 const {from,to,unit,count}=draft
 const first=monthOf(now)
 const [page,view]=useState(()=>to>moveMonth(first,11)?from:first)
 const [anchor,mark]=useState('')
 const [hover,point]=useState('')
 const months=Array.from({length:12},(_,i)=>moveMonth(page,i))
 const span=monthRange(page,months.at(-1))
 const allowed=m=>!anchor||(m>=moveMonth(anchor,-11)&&m<=moveMonth(anchor,11))
 const pair=m=>m<anchor?{from:m,to:anchor}:{from:anchor,to:m}
 const interior=anchor&&hover&&allowed(hover)?pair(hover):null
 function pick(m){
  if(anchor&&allowed(m)){
   modify({...draft,...pair(m)});mark('')
  }else{
   modify({...draft,from:m,to:m});mark(m)
  }
  point('')
 }
 function chooseUnit(u){
  if(u===unit)return
  const multiplier={days:1,weeks:7,months:30.44}
  modify({...draft,unit:u,count:clamp(Math.round((count||1)*multiplier[unit]/multiplier[u]),1,limits[u])})
 }
 function turn(dir){
  view(later(first,moveMonth(page,dir*6)));point('')
 }
 return <div className="dtFlexible">
  <div className="dtLength">
   <h3>How long?</h3>
   <Dial unit={unit} count={count} change={n=>modify({...draft,count:n})}/>
   <div role="group" aria-label="Duration unit" className="dtUnits">
    {units.map(u=><button type="button" key={u} aria-pressed={unit===u} onClick={()=>chooseUnit(u)}>{u[0].toUpperCase()+u.slice(1)}</button>)}
   </div>
  </div>
  <div className="dtSeasons">
   <h3>When can you leave?</h3>
   <div className="dtPages">
    <Arrow move={turn} disabled={page===first} label="six months"/>
    <span aria-live="polite">{span}</span>
    <Arrow next move={turn} disabled={moveMonth(page,17)>lastMonth} label="six months"/>
   </div>
   <div key={page} className="dtSeasonGrid" role="group" aria-label="Departure months" onMouseLeave={()=>point('')}>
    {months.map(m=><button key={m} type="button" aria-label={monthLong(m)} aria-pressed={m>=from&&m<=to}
     className={interior&&m>=interior.from&&m<=interior.to?'dtHover':''}
     onFocus={()=>point(m)} onBlur={()=>point('')} onMouseEnter={()=>point(m)} onClick={()=>pick(m)}>
     <strong>{monthShort(m)}</strong><small>{m.slice(0,4)}</small>
    </button>)}
   </div>
   <small>{anchor?'Pick a second month to extend the window.':'Choose one month or a range of up to 12.'}</small>
  </div>
 </div>
}

export function Dates({q,commit,close}){
 const now=today()
 const valid=d=>validDay(d)&&d>=now&&monthOf(d)<=lastMonth
 const start=valid(q.start)?q.start:''
 const saved=validDay(q.timing?.firstDeparture)&&valid(q.timing?.lastDeparture)&&q.timing.firstDeparture<=q.timing.lastDeparture?q.timing:null
 const [flexible,setMode]=useState(!!saved)
 const [page,view]=useState(monthOf(start||now))
 const [exact,setExact]=useState({start,end:start&&valid(q.end)&&q.end>start?q.end:'',flex:saved?0:q.flex??0})
 const [draft,modify]=useState(()=>({
  from:monthOf(saved?later(saved.firstDeparture,now):start||now),
  to:monthOf(saved?.lastDeparture||start||now),...initialDuration(q)
 }))
 const patch=flexible?flexibleTrip(draft,now):exactTrip(exact,now)
 const modeButtons=['Calendar','Flexible']
 function edit(k,value){
  const updated={...exact,[k]:value}
  if(k==='start'&&updated.end<=value)updated.end=''
  if(valid(value))view(monthOf(value))
  setExact(updated)
 }
 function summary(){
  if(!patch){
   if(flexible)return 'Choose 1 to '+limits[draft.unit]+' '+draft.unit+'.'
   if(!exact.start||!valid(exact.start))return 'Choose a departure date.'
   if(!exact.end||exact.end<=exact.start||nights(exact)>366)return 'Choose a return date within 366 nights.'
   return 'Choose flexibility from 0 to 365 days.'
  }
  if(flexible)return <><strong>{durationLabel(patch)} · {monthRange(draft.from,draft.to)}</strong><small>{plural(nights(patch),'night')} · Initial price check {range(patch)}</small></>
  const flex=patch.flex
  return <><strong>{range(patch)}</strong><small>{plural(nights(patch),'night')} · {flex?'Depart '+range({start:later(now,shift(patch.start,-flex)),end:shift(patch.start,flex)}):'Exact dates'}</small></>
 }
 return <div className="dtPicker">
  <div className={flexible?"dtBar dtFree":"dtBar"}>
   <div className="dtModes" role="group" aria-label="Travel date mode">
    {modeButtons.map((v,i)=><button key={v} type="button" aria-pressed={flexible===!!i} onClick={()=>setMode(!!i)}>
     {i===0?<CalendarBlank/>:<ArrowsOutLineHorizontal/>}{v}
    </button>)}
   </div>
   {!flexible&&<div className="dtTyped">
    <label>Departure<input aria-label="Departure date" type="date" min={now} max={lastMonth+'-31'} value={exact.start} onChange={e=>edit('start',e.target.value)}/></label>
    <label>Return<input aria-label="Return date" type="date" min={valid(exact.start)?shift(exact.start,1):now} max={valid(exact.start)?shift(exact.start,366):undefined} value={exact.end} onChange={e=>edit('end',e.target.value)}/></label>
   </div>}
  </div>
  {flexible?<Flexible draft={draft} modify={modify} now={now}/>:<>
   <Calendar exact={exact} setExact={setExact} page={page} view={view} now={now}/>
   <FlexSteps value={exact.flex} change={flex=>setExact({...exact,flex})}/>
  </>}
  <div className="dtSummary">
   <div role="status" aria-live="polite">{summary()}</div>
   <button type="button" className="dtCancel" onClick={close}>Cancel</button>
   <button type="button" className="primary" disabled={!patch} onClick={()=>{if(patch)commit(patch)}}>Apply dates</button>
  </div>
 </div>
}
