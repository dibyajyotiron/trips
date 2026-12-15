import {validDay} from './dates.mjs'
import {nights,shift,today} from './planner.mjs'

export const maxFareDays=31
export const maxRadius=(maxFareDays-1)/2

// Evaluate local calendar days first. Millisecond offsets from the current
// instant would drop today or shift dates at daylight-saving boundaries.
function windowFor(draft,key,label,now){
  const mode=draft[key+'Mode'] ?? 'exact'
  const anchor=draft[key]
  if(!validDay(anchor))return {error:'Choose a valid '+label+' date.'}
  let first=anchor,last=anchor
  if(mode==='between'){
    last=draft[key+'Until']
    if(!validDay(last))return {error:'Choose the last date for '+label+'.'}
    if(last<first)return {error:'The last '+label+' date must be on or after the first.'}
  }else if(mode==='after'||mode==='around'){
    const flex=draft[key+'Flex'] ?? 3
    const limit=mode==='after'?maxFareDays:maxRadius
    if(!Number.isInteger(flex)||flex<1||flex>limit)return {error:'Choose 1 to '+limit+' days for '+label+'.'}
    first=shift(anchor,mode==='after'?1:-flex)
    last=shift(anchor,flex)
    if(!validDay(last))return {error:'Choose an earlier '+label+' date.'}
  }else if(mode!=='exact')return {error:'Choose how flexible your '+label+' date is.'}

  if(last<now)return {error:'Choose today or a later date for '+label+'.'}
  if(first<now)first=now
  const count=1+nights({start:first,end:last})
  if(count>maxFareDays)return {error:'Choose up to '+maxFareDays+' dates for '+label+'.'}
  return {days:Array.from({length:count},(_,index)=>shift(first,index))}
}

export function farePair(start,end,tripType='return'){
  const span=nights({start,end})
  return span>=(tripType==='multi'?0:1)&&span<=366
}

export function fareDays(draft={},now=today()){
  const fail=error=>({outbound:[],inbound:[],error})
  const type=draft.tripType ?? 'return'
  if(!['oneway','return','multi'].includes(type))return fail('Choose a trip type.')
  const out=windowFor(draft,'start','departure',now)
  if(out.error)return fail(out.error)
  if(type==='oneway')return {outbound:out.days,inbound:[]}
  const label=type==='multi'?'second leg':'return'
  const back=windowFor(draft,'end',label,now)
  if(back.error)return fail(back.error)

  // Each axis contains only dates participating in at least one valid
  // itinerary. Overlapping ranges can still have unavailable cells.
  const outbound=out.days.filter(start=>back.days.some(end=>farePair(start,end,type)))
  if(!outbound.length)return fail(back.days.at(-1)<=out.days[0]
    ? (type==='multi'?'Choose a second leg on or after departure.':'Choose a return date after departure.')
    : 'Choose a '+label+' date within 366 days of departure.')
  const inbound=back.days.filter(end=>outbound.some(start=>farePair(start,end,type)))
  return {outbound,inbound}
}
