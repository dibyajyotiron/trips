import React from 'react'
import {ClockCounterClockwise,Plus,X,CaretRight,Trash} from '@phosphor-icons/react'
import {range} from './planner.mjs'
import './activity.css'

const label=row=>row.active?.name||row.results.slice(0,2).map(d=>d.name).join(' · ')||row.title||row.pick||row.recent[0]?.name||'Draft'
const outstanding=(row,checks)=>checks.activity?.(row.id)||{running:0,queued:0}
export function ActivityButton({history,checks,open}){
 const count=history.rows.reduce((total,row)=>{
  const {running,queued}=outstanding(row,checks)
  return total+running+queued
 },history.jobs.length)
 const unread=history.rows.some(row=>row.unread)
 return <button className="circle activityButton" aria-label="Search history" title={count?count+' active or queued · Search history':unread?'Search updates available':'Search history'} onClick={open}>
  <ClockCounterClockwise/>
  {unread&&!count&&<span className="activityDot" aria-label="Search updates available"/>}
  {!!count&&<span className="activityCount" aria-live="polite">{count}</span>}
 </button>
}

export function Activity({history,checks,focus,start,cancel,remove}){
 return <section className="searchActivity">
  <div className="between"><small>Searches stay in this window until you reload, close it or sign out.</small>
   <button className="secondary" onClick={start}><Plus/>New search</button>
  </div>
  {history.rows.map(row=>{
   const tasks=history.jobs.filter(job=>job.scope===row.id)
   const here=row.id===history.current.id
   const {running,queued}=outstanding(row,checks)
   const runningHere=history.jobs[0]?.scope===row.id
   const active=runningHere||running>0
   const waiting=tasks.length-Number(runningHere)+queued
   const state=active?'Running':waiting?'Queued':row.failure?'Needs attention':row.notice==='Search cancelled.'?'Cancelled':row.results.length||row.active||row.recent.length?'Ready':'Draft'
   const title=row.q.origin+' → '+label(row)
   return <article key={row.id} className={'activityRow'+(here?' current':'')}>
    <div className="between">
     <button className="activityOpen" aria-current={here?'true':undefined} onClick={()=>focus(row)}>
      <span>
       <small className={active||waiting?'activityLive':''}>{state}{row.unread?' · New':''}{here?' · Current':''}{row.results.length?' · '+row.results.length+' places':''}</small>
       <strong>{title}</strong>
       <small>{range(row.q)} · {row.q.adults} {row.q.adults===1?'adult':'adults'}{row.q.budget?' · '+row.q.currency+' '+row.q.budget:''}</small>
       {!!row.q.interests?.length&&<small>{row.q.interests.slice(0,3).join(' · ')}</small>}
      </span>
      <CaretRight/>
     </button>
     {!active&&!waiting&&!here&&<button title="Remove from history" aria-label={'Remove search '+title} onClick={()=>remove(row)}><Trash/></button>}
    </div>
    {tasks.map(job=><div className="activityTask between" key={job.id}>
     <small>{job===history.jobs[0]?'Running':'Queued · '+history.jobs.indexOf(job)} · {job.label}</small>
     <button aria-label={'Cancel '+job.label} onClick={()=>cancel(job)}><X/></button>
    </div>)}
    {(!!running||!!queued)&&<small>{running} active checks · {queued} queued</small>}
    {row.failure&&<small>{row.failure.message}</small>}
   </article>
  })}
 </section>
}
