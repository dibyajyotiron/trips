// All calendar arithmetic uses ISO civil dates, independent of the device's DST.
import {nights, range, shift, today} from './planner.mjs'

export const limits={days:366,weeks:52,months:12}
export const validDay=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && shift(s,0)===s
const validMonth=m=>validDay(m+'-01')
export const plural=(n,word)=>n+' '+word+(n===1?'':'s')
const fmtShort=new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'})
const fmtLong=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})
const fmtDay=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',weekday:'long',timeZone:'UTC'})
export const monthShort=month=>fmtShort.format(new Date(month+'-01'))
export const monthLong=month=>fmtLong.format(new Date(month+'-01'))
export const dayLong=day=>fmtDay.format(new Date(day))
export const monthOf=day=>day.slice(0,7)
export function moveMonth(month,offset){
 const anchor=new Date(month+'-01')
 anchor.setUTCMonth(anchor.getUTCMonth()+offset)
 return monthOf(anchor.toISOString())
}
export function lastDay(month){
 return shift(moveMonth(month,1)+'-01',-1)
}
// Calendar-month moves keep the day of the month, clamped to its final day.
export function addMonths(day,count){
 const month=moveMonth(monthOf(day),count)
 const candidate=month+day.slice(7)
 return validDay(candidate)?candidate:lastDay(month)
}
export function calendarGrid(month){
 const start=month+'-01'
 const padding=(new Date(start).getUTCDay()+6)%7
 const num=+lastDay(month).slice(-2)
 return Array.from({length:42},(_,i)=>i<padding||i>=padding+num?null:shift(start,i-padding))
}

export function monthRange(first,last){
 const a=monthOf(first),b=monthOf(last)
 if(a===b)return monthShort(a)+' '+a.slice(0,4)
 const showYear=a.slice(0,4)!==b.slice(0,4)
 return monthShort(a)+(showYear?' '+a.slice(0,4):'')+' – '+monthShort(b)+' '+b.slice(0,4)
}

export function timingLabel(q){
 const t=q.timing
 if(validDay(t?.firstDeparture)&&validDay(t?.lastDeparture))return monthRange(t.firstDeparture,t.lastDeparture)
 return validDay(q.start)&&validDay(q.end)?range(q):'Choose dates'
}

export function durationLabel(q){
 const t=q.timing
 if(t&&typeof t.unit==='string'&&Object.hasOwn(limits,t.unit)&&Number.isInteger(t.count))return plural(t.count,t.unit.slice(0,-1))
 if(!validDay(q.start)||!validDay(q.end))return 'Trip length'
 return plural(nights(q),'night')+(q.flex?' · ±'+plural(q.flex,'day'):'')
}

export function initialDuration(q){
 const t=q.timing
 if(t&&typeof t.unit==='string'&&Object.hasOwn(limits,t.unit)&&Number.isInteger(t.count)&&t.count>=1&&t.count<=limits[t.unit])
  return {unit:t.unit,count:t.count}
 const span=nights(q)
 if(!Number.isInteger(span)||span<1||span>366)return {unit:'weeks',count:1}
 const months=Math.round(span/30.44)
 if(months&&addMonths(q.start,months)===q.end)return {unit:'months',count:months}
 return span%7===0?{unit:'weeks',count:span/7}:{unit:'days',count:span}
}

export function exactTrip({start,end,flex},now=today()){
 if(!validDay(start)||!validDay(end)||start<now||start>=end||nights({start,end})>366||
    !Number.isInteger(flex)||flex<0||flex>365||shift(end,flex).length!==10)return null
 return {start,end,flex,timing:null}
}

export function flexibleTrip({from,to,unit,count},now=today()){
 if(!validMonth(from)||!validMonth(to)||from<monthOf(now)||from>to||to>moveMonth(from,11)||
    to>'9997-12'||typeof unit!=='string'||!Object.hasOwn(limits,unit)||!Number.isInteger(count)||count<1||count>limits[unit])return null
 const firstDeparture=from+'-01'<now?now:from+'-01',lastDeparture=lastDay(to)
 // An exact anchor is needed for suppliers before discovery. Keep the same
 // number of nights across searches so alternative totals stay comparable.
 const width=nights({start:firstDeparture,end:lastDeparture})
 const start=shift(firstDeparture,Math.floor(width/2))
 const end=unit==='months'?addMonths(start,count):shift(start,count*(unit==='weeks'?7:1))
 return {start,end,flex:Math.ceil(width/2),timing:{
  firstDeparture,lastDeparture,nights:nights({start,end}),unit,count
 }}
}

export function selectRange(current,day){
 const start=current.start
 if(!start||current.end||day<start||nights({start,end:day})>366)return {start:day,end:''}
 return day===start?current:{start,end:day}
}
