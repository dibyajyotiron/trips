import React,{useEffect,useState} from 'react'
import {ArrowCircleDown,CircleNotch,X} from '@phosphor-icons/react'
import './update.css'

const readPhase=()=>document.documentElement.dataset.tripsUpdate

// The native app owns the trusted click handler in an isolated WebKit world.
// Display state only. A web page never receives a feed URL or installer command.
export function UpdateButton(){
 const [phase,setPhase]=useState(readPhase)
 useEffect(()=>{
  const sync=()=>setPhase(readPhase())
  const observer=new MutationObserver(sync)
  observer.observe(document.documentElement,{attributeFilter:['data-trips-update']})
  sync()
  return ()=>observer.disconnect()
 },[])
 if(!phase)return null
 const idle=phase==='idle',failed=phase==='unavailable'
 const text=phase==='checking'?'Checking…':'Downloading…'
 const label=failed?'Update service unavailable':idle?'Check for updates and download':'Cancel update '+(phase==='checking'?'check':'download')
 return <button type="button" className="downloadTrips" disabled={failed} data-trips-download=""
   aria-label={label} title={label}>
  {idle||failed?<ArrowCircleDown weight="duotone"/>:<>
   <CircleNotch className="updateSpinner"/><X className="updateCancel"/>
   <span role="status">{text}</span>
  </>}
 </button>
}
