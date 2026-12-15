import React,{useState} from 'react'
import {LockSimple,WarningCircle} from '@phosphor-icons/react'
import {storage} from './storage.mjs'
import {tripText} from './planner.mjs'

export function StorageNotice({mode,legacy}){
 const [confirm,setConfirm]=useState(false)
 if(mode==='encrypted')return null
 const failed=mode==='failed'
 return <aside className={'storageNotice'+(failed?' unavailable':'')} role={failed?'alert':'note'}>
  {failed?<WarningCircle/>:<LockSimple/>}
  <div>
   <strong>{failed?'Encrypted storage unavailable':'Temporary session'}</strong>
   <p>{failed?'Bookmark and preference changes last until you reload or close this window. Reopen Trips to retry.':'New bookmarks and preferences clear when you reload or close this tab.'}</p>
   {legacy==='present'&&<>
    <p>Earlier versions left unencrypted Trips data in this browser. This session won’t use it.</p>
    {confirm?<><p>This permanently removes older Trips data for all accounts in this browser at this address, including saved trips and preferences.</p>
     <div className="inline"><button className="textLink" onClick={()=>storage.removeLegacy()}>Delete old data</button>
     <button className="textLink" onClick={()=>setConfirm(false)}>Cancel</button></div></>
     :<button className="textLink" onClick={()=>setConfirm(true)}>Review removal</button>}
   </>}
   {legacy==='blocked'&&<p>Trips couldn’t check or remove old unencrypted data. Use your browser’s site data settings to remove it.</p>}
  </div>
 </aside>
}

export function CopyTrip({d,q}){
 // Keep the reviewed text stable if an automatic price check finishes meanwhile.
 const [text]=useState(()=>tripText(d,q))
 const [result,setResult]=useState('')
 async function copy(){
  try{await navigator.clipboard.writeText(text);setResult('Copied to clipboard.')}
  catch{setResult('Clipboard access unavailable. Select and copy the preview manually.')}
 }
 return <section className="stack copyTrip">
  <p>Review your trip before copying. Other apps, clipboard history or synced devices may keep an unencrypted copy.</p>
  <textarea readOnly spellCheck={false} autoComplete="off" aria-label="Trip preview" rows={10} value={text}/>
  <small>Your profile, notes, entry checks and booking links are excluded. The itinerary may still reflect personal details.</small>
  <button type="button" className="primary" onClick={copy}>Copy to clipboard</button>
  {result&&<small role="status">{result}</small>}
 </section>
}
