import React from 'react'
import {ClockCounterClockwise,Plus,Info,CaretRight,Trash} from '@phosphor-icons/react'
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

export function NewSearch({start}){
 return <button className="activityNew" onClick={start}><Plus weight="bold"/>New search</button>
}

export function Activity({history,checks,focus,cancel,remove}){
 return <section className="searchActivity">
  {history.rows.map(row=>{
   const tasks=history.jobs.filter(job=>job.scope===row.id)
   const here=row.id===history.current.id
   const {running,queued}=outstanding(row,checks)
   const runningHere=history.jobs[0]?.scope===row.id
   const active=runningHere||running>0
   const waiting=tasks.length-Number(runningHere)+queued
   const state=active?'Running':waiting?'Queued':row.failure?'Needs attention':row.notice==='Search cancelled.'?'Cancelled':row.results.length||row.active||row.recent.length?'Ready':'Draft'
   const title=row.q.origin+' → '+label(row)
   return <article key={row.id} data-state={state} className={'activityRow'+(here?' current':'')}>
    <div className="activityMain">
     <button className="activityOpen" aria-current={here?'true':undefined} onClick={()=>focus(row)}>
      <span>
       <span className="activityMeta">
        <span className="activityState">{state}{state==='Queued'&&tasks.length===1&&' #'+history.jobs.indexOf(tasks[0])}</span>
        {row.unread&&<span className="activityUnread">New</span>}
        {here&&<span>Current</span>}
        {!!row.results.length&&<span>{row.results.length} {row.results.length===1?'place':'places'}</span>}
       </span>
       <strong title={title}>{title}</strong>
       <small className="activityFacts"><span>{range(row.q)}</span><span>{row.q.adults} {row.q.adults===1?'adult':'adults'}</span>{row.q.budget>0&&<span>{row.q.currency} {row.q.budget}</span>}</small>
       {!!row.q.interests?.length&&<small>{row.q.interests.slice(0,3).join(' · ')}</small>}
      </span>
      <CaretRight/>
     </button>
     {!active&&!waiting&&!here&&<button className="activityRemove" title="Remove from history" aria-label={'Remove search '+title} onClick={()=>remove(row)}><Trash/></button>}
    </div>
    {tasks.map(job=><div className="activityTask" key={job.id}>
     <small>{job!==history.jobs[0]&&(tasks.length>1||active)&&'Queued #'+history.jobs.indexOf(job)+' · '}{job.label}</small>
     <button aria-label={'Cancel '+job.label} onClick={()=>cancel(job)}>Cancel</button>
    </div>)}
    {(!!running||!!queued)&&<small className="activityChecks">{[running&&running+' active '+(running===1?'check':'checks'),queued&&queued+' queued'].filter(Boolean).join(' · ')}</small>}
    {row.failure&&<small>{row.failure.message}</small>}
   </article>
  })}
  <small className="activityHint"><Info/><span>History clears when you reload, close Trips or sign out.</span></small>
 </section>
}
