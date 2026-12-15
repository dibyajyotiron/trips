import React,{useId} from 'react'
import {CaretDown} from '@phosphor-icons/react'
import {dateLabel,nights,shift,today} from './planner.mjs'
import {plural,validDay} from './dates.mjs'
import {fareDays,maxFareDays,maxRadius} from './fare-dates.mjs'
import './fare-dates.css'

const modes={exact:'Exact',around:'Around',between:'Between',after:'After'}

function DateField({draft,change,field,label,days,now}){
  const input=useId()
  const date=draft[field] || ''
  const modeKey=field+'Mode',flexKey=field+'Flex',untilKey=field+'Until'
  const mode=draft[modeKey] || 'exact',flex=draft[flexKey] ?? 3,until=draft[untilKey] || ''
  const limit=mode==='around'?maxRadius:maxFareDays
  function chooseMode(value){
    const patch={[modeKey]:value}
    if(value==='between'&&validDay(date)&&(!validDay(until)||until<date||nights({start:date,end:until})>=maxFareDays))
      patch[untilKey]=shift(date,2)
    if(value==='around'&&flex>maxRadius)patch[flexKey]=maxRadius
    change(patch)
  }
  function chooseDate(value){
    const patch={[field]:value}
    // Preserve the old span if the new anchor would invalidate the range.
    if(mode==='between'&&validDay(value)&&(!validDay(until)||until<value||nights({start:value,end:until})>=maxFareDays)){
      const span=nights({start:date,end:until})
      patch[untilKey]=shift(value,Number.isInteger(span)&&span>=0&&span<maxFareDays?span:2)
    }
    change(patch)
  }
  return <div className="flightDate">
    <div className="flightDateTitle">
      <label htmlFor={input}>{label}</label>
      <span className="flightDatePicker">
        <select aria-label={label+' flexibility'} value={mode} onChange={e=>chooseMode(e.target.value)}>
          {Object.entries(modes).map(([key,text])=><option key={key} value={key}>{text}</option>)}
        </select>
        <CaretDown weight="bold" aria-hidden="true"/>
      </span>
    </div>
    <div className="flightDateBox">
      <input type="date" id={input} aria-label={label+' date'} value={date}
        min={mode==='exact'?now:undefined} onChange={e=>chooseDate(e.target.value)}/>
      {field==='start'&&<button type="button" onClick={()=>chooseDate(now)}>Today</button>}
    </div>
    {mode==='between'&&<div className="flightDateBox">
      <span>to</span>
      <input type="date" aria-label={label+' through date'} value={until}
        min={date>now?date:now} onChange={e=>change({[untilKey]:e.target.value})}/>
    </div>}
    {(mode==='around'||mode==='after')&&<div className="flightDateBox flightDatePicker">
      <select aria-label={label+' flexible days'} value={flex} onChange={e=>change({[flexKey]:Number(e.target.value)})}>
        {Array.from({length:limit},(_,i)=><option key={i} value={i+1}>
          {mode==='around'?'± '+plural(i+1,'day'):i?'Next '+plural(i+1,'day'):'Next day only'}
        </option>)}
      </select>
      <CaretDown aria-hidden="true"/>
    </div>}
    {mode!=='exact'&&days.length>0&&<small aria-live="polite">
      {dateLabel(days[0])}{days.length>1?' – '+dateLabel(days.at(-1)):''} · {plural(days.length,'date')}
    </small>}
  </div>
}

export function FlightDates({draft,change}){
  const now=today()
  const {outbound,inbound}=fareDays(draft,now)
  return <div className="flightDates">
    <div className="flightDateFields">
      <DateField {...{draft,change,now}} field="start" label="Departure" days={outbound}/>
      {draft.tripType!=='oneway'&&<DateField {...{draft,change,now}} field="end"
        label={draft.tripType==='multi'?'Second leg':'Return'} days={inbound}/>}
    </div>
  </div>
}
