import {localRetention} from './storage.mjs'
import React,{useState} from 'react'
import {ArrowUpRight, UserCircle, BookmarkSimple, CopySimple, Check} from '@phosphor-icons/react'

const prompt='Summarize only my travel preferences that you know from our previous chats in under 1,200 characters. Include preferred destinations, hotel features, food, activities, pace, transport and things to avoid. Omit names, contact details, health, ID numbers, documents and private financial information. Use only things I told you. Do not guess anything. I will review this before using it in my travel planner.'

export function Personal({value,onChange,saved=[]}){
 const [copied,setCopied]=useState(false)
 const [manual,setManual]=useState(false)
 const text=value.personalContext||''
 const on=!!value.usePersonalContext
 const places=[...new Set(saved.map(v=>v.d?.name).filter(Boolean))].slice(0,6)
 async function copy(){
  try{await navigator.clipboard.writeText(prompt);setCopied(true)}
  catch{setManual(true)}
 }
 return <section className="personal" aria-label="Personal context">
  <div className="between"><h3><UserCircle/>Personal context</h3>
   <button type="button" className="checkSwitch" aria-label="Use personal context" role="switch" aria-checked={on}
    onClick={()=>onChange({usePersonalContext:!on})}><i/>{on?'On':'Off'}</button></div>
  <p>ChatGPT sign-in keeps your chats and memory private. {on?'Trips sends the text below with each research request, including automatic map searches.':'Turn this on to add a travel summary you’ve reviewed.'}</p>
  {on&&<>
   <textarea autoComplete="off" spellCheck={false} aria-label="Personal travel context" maxLength={1500} rows={4} value={text}
    onChange={e=>onChange({personalContext:e.target.value})}
    placeholder="I prefer a walkable neighbourhood, a quiet room, a pool and a gym. I’ve already visited…"/>
   <div className="between"><small>{localRetention()} · {text.length}/1500</small>
    {!!text&&<button className="textLink" type="button" onClick={()=>onChange({personalContext:''})}>Clear text</button>}</div>
   {places.length>0&&<button className="textLink" type="button" disabled={text.length>=1500} onClick={()=>onChange({personalContext:(text.trim()+'\nPlaces I bookmarked in Trips: '+places.join(', ')+'.').trim().slice(0,1500)})}><BookmarkSimple/>Add saved places to the text</button>}
   <details><summary>Bring in a summary from ChatGPT</summary>
    <p>Copy this prompt into ChatGPT. Review the answer and paste only what you want to share above. Leave out IDs, credentials and document numbers.</p>
    <div className="inline"><button type="button" className="textLink" onClick={copy}>{copied?<Check/>:<CopySimple/>}{copied?'Copied':'Copy prompt'}</button>
    <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT <ArrowUpRight/></a></div>
    {manual&&<textarea aria-label="Prompt to copy" readOnly onFocus={e=>e.target.select()} rows={4} value={prompt}/>}
   </details>
  </>}
  {!on&&!!text&&<div className="between"><small>Excluded from research · {localRetention()}.</small><button type="button" className="textLink" onClick={()=>onChange({personalContext:''})}>Clear text</button></div>}
 </section>
}
