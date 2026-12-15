import React,{useEffect,useRef,useState} from 'react'
import {Camera,ArrowUpRight} from '@phosphor-icons/react'
import collection from './images.json'
import {collectionPhoto} from './photo-library.mjs'
import {airports} from './gateways.mjs'
import './photography.css'

// Cache a small set of already displayed thumbnails so opening the same
// destination or a saved trip doesn't re-run its network queries.
const recent=new Map()
function requestPhoto(input){
 const key=JSON.stringify(input)
 const old=recent.get(key)
 if(old?.until>Date.now())return old.promise
 const entry={until:Date.now()+60_000}
 entry.promise=fetch('/api/photo',{method:'POST',headers:{'Content-Type':'application/json'},
   body:key,signal:AbortSignal.timeout(18_000)})
  .then(r=>r.ok?r.json():null)
  .then(data=>{
   if(!/^data:image\/(?:jpeg|webp);base64,/.test(data?.src))return null
   entry.until=Date.now()+600_000
   return data
  }).catch(()=>null)
 recent.set(key,entry)
 if(recent.size>16)recent.delete(recent.keys().next().value)
 return entry.promise
}
function Credits({image,example}){
 const ref=useRef()
 return <details ref={ref} className="photoCredit" onClick={e=>e.stopPropagation()}
  onKeyDown={e=>{if(e.key==='Escape'&&ref.current.open){e.preventDefault();e.stopPropagation();ref.current.open=false}}}
  onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))ref.current.open=false}}>
  <summary aria-label="Photo credit" title="Photo credit"><Camera/></summary>
  <span>
   {example&&<b>{image.title} · Reference only</b>}
   {image.href?<a href={image.href} target="_blank" rel="noreferrer noopener">{image.credit}<ArrowUpRight/></a>:image.credit}
   {image.illustrative&&<small>{example?'Example property':image.title}</small>}
   {image.license&&<small>{image.licenseURL?<a href={image.licenseURL} target="_blank" rel="noreferrer noopener">{image.license}<ArrowUpRight/></a>:image.license} · Cropped to fit</small>}
  </span>
 </details>
}

function Frame({id,kind,name,country,lat,lng,alt,quote,className,onResult}){
 const box=useRef(),notify=useRef(onResult)
 const [visible,setVisible]=useState(false),[image,setImage]=useState(null),[loaded,setLoaded]=useState(false)
 const near=Number.isFinite(lat)&&Number.isFinite(lng)
 const example=kind==='hotel'&&!name
 const requested=useRef(false)
 notify.current=onResult
 useEffect(()=>{
  if(!window.IntersectionObserver)return
  const watcher=new IntersectionObserver(entries=>{
   if(entries.some(e=>e.isIntersecting)){setVisible(true);watcher.disconnect()}
  },{rootMargin:'140px'})
  watcher.observe(box.current)
  return ()=>watcher.disconnect()
 },[])
 // Use only allowlisted location fields in the image request, never {...trip}.
 const local=async()=>{
  if(requested.current)return null
  requested.current=true
  const byHandle=quote?.photo?await requestPhoto({photo:quote.photo}):null
  return byHandle||requestPhoto({kind,name,country,lat,lng})
 }
 useEffect(()=>{
  if(!visible)return
  let current=true
  const first=collectionPhoto({kind,id,name,country,lat,lng,quote},airports,collection)
  if(first)setImage(first)
  else local().then(result=>{
   if(!current)return
   if(result)setImage(result)
   else notify.current?.(false)
  })
  return ()=>{current=false}
 },[visible])
 // A dead Unsplash origin must not strand the rest of a result.
 useEffect(()=>{
  if(!image?.illustrative||loaded)return
  const timer=setTimeout(failed,6500)
  return ()=>clearTimeout(timer)
 },[image,loaded])
 async function failed(){
  setLoaded(false)
  setImage(null)
  const replacement=await local()
  if(replacement)setImage(replacement)
  else notify.current?.(false)
 }
 const x=near?(lng+180)/360:.54,y=near?(90-lat)/180:.34
 return <div className={'tripPhoto '+(className||'')} ref={box} data-loaded={loaded?'yes':'no'}>
  {!loaded&&<div className="photoTerrain" aria-hidden="true" style={{'--orbital-texture':'url(/explore/day.jpg)','--atlas-x':x,'--atlas-y':Math.min(.84,Math.max(.16,y))}}>
   {near&&<i/>}
  </div>}
  {image&&<img className="photoScene" src={image.src} alt={alt??image.title??name??country}
    crossOrigin={image.illustrative?'anonymous':undefined} referrerPolicy="no-referrer" draggable="false"
    decoding="async" onLoad={()=>{setLoaded(true);notify.current?.(true,image.title||name)}} onError={failed}/>}
  {loaded&&image&&<>
    {example&&<span className="photoExample">Example · {image.title}</span>}
    <Credits image={image} example={example}/>
  </>}
 </div>
}

export function Photo({id,name,country,lat,lng,alt,kind='place',quote,className,onResult}){
 const title=kind==='hotel'?quote?.title||name:kind==='country'?country||name:name
 const key=JSON.stringify([id,title,country,lat,lng,kind,quote?.photo])
 return <Frame key={key} {...{id,country,lat,lng,alt,kind,quote,className,onResult}} name={title}/>
}
