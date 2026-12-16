import React,{useEffect,useLayoutEffect,useState,useRef,useSyncExternalStore} from 'react'
import {storage,localRetention} from './storage.mjs'
import {CopyTrip,StorageNotice} from './privacy.jsx'
import {createRoot} from 'react-dom/client'
import {OpenAiLogo,BookmarkSimple,SlidersHorizontal,Compass,ArrowRight,Check,X,SignOut,ArrowLeft,CaretDown,Info,Trash,ArrowsClockwise,IdentificationCard as Passport,PlugsConnected,Scales} from '@phosphor-icons/react'
import Globe from './globe.jsx'
import {airports,gateways} from './gateways.mjs'
import {api,planUsageURL,read,save,authorize,authErrors,detail,defaults,marketPatch,restoreProfile,today,shift,range,costs,validate,keyFor,links} from './planner.mjs'
import {Sheet,Picker,Profile,Logo,Form,Connections,Details,Cards,Compare,Link} from './extras.jsx'
import {Dates} from './dates.jsx'
import {Brief,Gallery,Cover,ResearchToggle} from './discovery.jsx'
import {useChecks} from './background.jsx'
import {createExplorations,appendChoices,distinctCountries,putDestination} from './explorations.mjs'
import {ActivityButton,Activity,NewSearch} from './activity.jsx'
import {jobKey,combineTrip,researchBody} from './journey.mjs'
import './style.css'
import './voyage.css'
import './reader.css'
import {FlightExplorer} from './flight-explorer.jsx'
import {flightDraft,createFlightScans,airportFor} from './fare-search.mjs'
import {UpdateButton} from './update.jsx'
import {countryIdentity,shortlistSelection} from './map-countries.mjs'
import {previousPicks, rememberPicks, forgetPicks, withoutContext, restoreSaved} from './search-history.mjs'

const find=id=>airports.find(a=>a.id===id)
const recordKey=auth=>auth?.activeId||'local'
const preferenceFields=['origin','originName','adults','currency','market','marketOverride','style','pace','interests','avoid','weather','passport','residence','usePersonalContext','personalContext']
const preferences=q=>Object.fromEntries(preferenceFields.map(k=>[k,q[k]]))
const nativeApp=()=>navigator.userAgent.includes('TripsDesktop/')
function openLoginTab(){
 const tab=window.open('about:blank','_blank')
 if(!tab)throw Error('Allow a sign-in window for this local app and try again.')
 tab.opener=null
 return tab
}
function Main(){
 const storageState=useSyncExternalStore(storage.subscribe,storage.snapshot)
 const [searches]=useState(()=>createExplorations(defaults()))
 const historyState=useSyncExternalStore(searches.subscribe,searches.snapshot)
 const {current:work,jobs}=historyState
 const {q,results,active,pick,listArea,recent,failure}=work
 const setCurrent=fields=>searches.patch(searches.snapshot().current.id,fields)
 const setQ=q=>setCurrent({q}),setPick=pick=>setCurrent({pick}),setFailure=failure=>setCurrent({failure})
 const [user,setUser]=useState(null),[suppliers,setSuppliers]=useState([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(''),[login,setLogin]=useState(false)
 const [wego,setWego]=useState(false),[wegoExpiry,setWegoExpiry]=useState(null)
 const [modal,setModal]=useState(''),[full,setFull]=useState(false)
 const [saved,setSaved]=useState([]),[view,setView]=useState('explore')
 const isSavedView=view==='saved',inFlights=view==='flights'
 const [scans]=useState(()=>createFlightScans())
 const flightRows=useSyncExternalStore(scans.subscribe,scans.snapshot)
 const [flight,setFlight]=useState(null)
 const lastFlightPlanner=useRef('')
 const scanning=flightRows.some(row=>row.busy||row.googleChecking?.length)
 const awayFromPlanner=useRef(false),savedOwners=useRef(new Map()),scroll=useRef(new Map())
 const setSavedView=value=>{awayFromPlanner.current=value;setView(value?'saved':'explore')}
 const [seen,setSeen]=useState([])
 const forget=()=>{forgetPicks(storage,recordKey(identity.current));setSeen([])}
 const [spotlight,setSpotlight]=useState(null),[auto,setAutoState]=useState(true)
 const activeTask=active&&jobs.find(job=>job.scope===work.id&&job.target===keyFor(active,q))
 const task=activeTask||jobs.find(job=>job.scope===work.id)
 const clearHistory=(query=defaults())=>{
   searches.reset(query);checks.stop();scans.clear();setFlight(null);savedOwners.current.clear();scroll.current.clear();setSpotlight(null);setSavedView(false)
 }
 const setAuto=value=>{
  if(!value)checks.stop()
  setAutoState(value);save(storage,'auto.'+recordKey(identity.current),value)
 }
 const action=useRef(),panel=useRef(),pending=useRef(),loginId=useRef(0),savedRef=useRef([]),identity=useRef(null)
 const origin=find(q.origin)||{id:q.origin,name:q.originName||q.origin,lng:30,lat:22,unmapped:true}
 const connections=suppliers.filter(s=>s.configured).length
 const online=connections>0
 const group=country=>(gateways[country]||[]).filter(d=>d.id!==q.origin)
 const setAccount=a=>{
   const previous=identity.current,changed=recordKey(previous)!==recordKey(a)
   if(changed){
    clearHistory()
    setModal('');setMessage('');setFull(false)
   }
   if(changed||!previous)setSeen(previousPicks(storage,recordKey(a)))
   if(changed||!previous)setAutoState(read(storage,'auto.'+recordKey(a),true))
   identity.current=a;setUser(a)
   const list=read(storage,'saved.'+recordKey(a),[])
   setSaved(list);savedRef.current=list
   if(changed||!previous)setQ(restoreProfile(a))
 }
 // Keep unsaved drafts only in this window, scoped to the current profile.
 useEffect(()=>{
  if(user&&!login&&user===identity.current)storage.drafts.set(recordKey(user),withoutContext(q))
 },[q,user,login])
 const close=()=>setModal('')
 const goTop=(details=false)=>{
   panel.current?.scrollTo(0,0)
   if(window.innerWidth<821)requestAnimationFrame(()=>{
    if(details)panel.current?.scrollIntoView?.({block:'start'})
    else window.scrollTo?.(0,0)
   })
 }
 const cancel=()=>{action.current?.abort();action.current=null;setBusy('')}
 const rememberScroll=()=>{
  if(!awayFromPlanner.current)scroll.current.set(searches.snapshot().current.id,{panel:panel.current?.scrollTop||0,page:window.scrollY||0})
 }
 useLayoutEffect(()=>{
  const pos=view==='explore'&&scroll.current.get(work.id)
  if(panel.current)panel.current.scrollTop=pos?.panel||0
  if(window.innerWidth<821)window.scrollTo?.(0,pos?.page||0)
 },[work.id,view])
 const leave=()=>{
  rememberScroll();setSavedView(false);setSpotlight(null);setFull(false);setMessage('');close()
 }
 const focus=row=>{
  leave();searches.focus(row.id);searches.patch(row.id,{unread:false})
 }
 const startSearch=(query=q,fields={})=>{
  leave()
  const old=searches.snapshot().current
  const row=searches.start(query,fields)
  if(!fields.fromSaved&&!old.title&&!old.active&&!old.results.length&&!old.recent.length&&!old.failure&&!searches.pending(old.id)){
   searches.remove(old.id);scroll.current.delete(old.id)
  }
  return row
 }
 const reset=()=>{startSearch(q);goTop()}
 const change=next=>{
   const query={...q,...next,...(next.origin?marketPatch(next.origin,next.marketOverride??q.marketOverride):{}),...(next.start&&!next.end&&next.start>=q.end&&next.start.slice(0,4)!=='9999'?{end:shift(next.start,7)}:{})}
   setMessage('')
   // Fork at the first edit. The running request keeps its exact dates,
   // profile and selection, even if its result arrives during the edit.
   if(task||work.title||work.recent.length)startSearch(query,{pick})
   else setCurrent({q:query,failure:null})
 }
 const persist=(a,data)=>{if(!save(storage,'prefs.'+recordKey(a),preferences(data)))setMessage('Could not save preferences on this device.')}
 const saveList=items=>{const list=items.map(item=>({...item,q:{...withoutContext(item.q),notes:''}}));savedRef.current=list;setSaved(list);if(!save(storage,'saved.'+recordKey(identity.current),list))setMessage('Could not save this bookmark. Changes will last for this session only.')}
 const isKept=(d,query=q)=>saved.some(s=>s.key===keyFor(d,query))
 const keep=(d,query=q)=>{
   const key=keyFor(d,query)
   if(isKept(d,query))savedOwners.current.delete(key)
   else savedOwners.current.set(key,work.id)
   saveList(isKept(d,query)?saved.filter(s=>s.key!==key):[{key,d,q:query,withContext:!!query.usePersonalContext},...saved])
 }
 const update=(d,query=q,scope=work.id)=>{
   const row=searches.row(scope)
   if(!row)return
   searches.patch(scope,putDestination(row,d))
   const key=keyFor(d,query)
   const owner=savedOwners.current.get(key)
   if(row.linked===owner&&owner!=null)searches.patch(scope,{linked:null})
   if((row.linked===owner&&owner!=null||owner===scope||owner==null&&scope===searches.snapshot().current.id)&&savedRef.current.some(s=>s.key===key)){
    savedOwners.current.set(key,scope)
    for(const other of searches.snapshot().rows){
     if(other.linked===scope&&other.active&&keyFor(other.active,other.q)===key){
      searches.patch(other.id,putDestination(other,d))
     }
    }
    saveList(savedRef.current.map(s=>s.key===key?{key,d,q:query,withContext:!!query.usePersonalContext}:s))
   }
 }
 const choose=d=>{
   checks.clearPending();setSpotlight(null);setFull(false);setSavedView(false);setMessage('');close()
   setCurrent({active:d,pick:d.atlas||listArea})
   goTop(true)
 }
 const openBookmark=({d,q:query,key})=>{
  const parent=work.fromSaved||work.id
  const data=restoreSaved(query,q)
  const owner=searches.row(savedOwners.current.get(key))
  if(owner?.fromSaved&&owner.active&&keyFor(owner.active,owner.q)===key){
   focus(owner)
   searches.patch(owner.id,{fromSaved:parent})
  }else{
   // A bookmark opened during its own check follows the original result
   // until the user makes an independent edit.
   const link=owner?.id
   const item=startSearch(data,{active:d,pick:d.atlas||'',fromSaved:parent,linked:link,viewed:new Map([[key,d]])})
   if(!link)savedOwners.current.set(key,item.id)
  }
 }
 const start=label=>{cancel();const controller=new AbortController();action.current=controller;setBusy(label);setMessage('');return controller}
 const finish=c=>{if(action.current===c){action.current=null;setBusy('')}}
 const checks=useChecks({
  scope:work.id,
  merge:(d,query,res,type,scope=work.id)=>{
    const row=searches.row(scope)
    if(!row)return
    const live=row.viewed.get(keyFor(d,query))||d
    update(combineTrip(live,res,type),query,scope)
  },
  onAuth:async()=>{
   try{
    const a=await api('/auth/status')
    if(recordKey(a)!==recordKey(identity.current))storage.drafts.clear()
    setAccount(a)
   }catch{}
  }
 })
 const prices=(d,query=q,enabled=online)=>checks.prices(d,query,enabled,true)
 async function loadFeeds(){
  const status=await api('/api/providers')
  setSuppliers(status.providers);setWego(!!status.wego?.connected);setWegoExpiry(status.wego?.expiresAt||null)
  return status.providers.some(p=>p.configured)
 }
 async function connectWego(){
   close();setMessage('')
   if(wego){
    try{await api('/wego/logout',new URLSearchParams());await loadFeeds();setMessage('Wego session disconnected.')}
    catch(e){setMessage(e.message)}
    return
   }
   const c=start('Finish signing in to Wego in your browser')
   let tab
   try{
     if(!nativeApp())tab=openLoginTab()
     const {authorizeURL}=await api('/wego/login',new URLSearchParams(),c.signal)
     if(c.signal.aborted){tab?.close();return}
     const url=new URL(authorizeURL)
     if(url.origin!=='https://auth.wego.com'||url.pathname!=='/user-auth/v2/users/oauth/authorize')throw Error('Unexpected Wego sign-in address.')
     if(tab)tab.location.assign(url.href)
     else location.assign(url.href)
     const end=Date.now()+600000
     while(!c.signal.aborted&&Date.now()<end){
       await new Promise(resolve=>setTimeout(resolve,1250))
       if(c.signal.aborted)return
       const result=await api('/wego/result',new URLSearchParams(),c.signal)
       if(result.pending)continue
       if(!result.connected)throw Error('Wego sign-in was not completed.')
       const ready=await loadFeeds()
       if(c.signal.aborted)return
       finish(c)
       if(inFlights)setMessage('Wego connected. Compare fares when ready.')
       else if(active&&ready)await prices(active,q,true)
       else setMessage('Wego connected. Choose a country to check flights and hotels.')
       return
     }
     if(!c.signal.aborted)throw Error('The Wego sign-in timed out. Please try again.')
   }catch(e){if(!c.signal.aborted)setMessage(e.message)}finally{finish(c)}
 }
 function country(name,airport){
   if(login)return
   const issue=validate(q)
   if(issue){close();setFull(false);setMessage(issue);return}
   // A click on a highlighted country should open the researched trip, with
   // its actual flexible dates. An explicit airport remains a separate choice.
   const match=shortlistSelection(name,airport,active,results)
   if(match){
    choose(match)
    checks.prices(match,q,online)
    return
   }
   const gateway=airport||group(name)[0]
   if(!gateway){
    reset();setPick(name);setMessage('No other airport is indexed here. You can still research cities with ChatGPT.');return
   }
   setPick(name)
   const d={...gateway,atlas:name,start:q.start,end:q.end}
   const key=keyFor(d,q)
   const candidate=results.find(v=>keyFor(v,q)===key)
   const savedTrip=saved.find(s=>s.key===key)
   const compatible=savedTrip&&!q.usePersonalContext&&!savedTrip.withContext&&['passport','residence','style','pace','weather','notes','interests','avoid','budget'].every(k=>JSON.stringify(savedTrip.q[k])===JSON.stringify(q[k]))
   const old=active&&keyFor(active,q)===key?active:work.viewed.get(key)||candidate||(compatible?savedTrip.d:null)
   const item=old?{...old,atlas:name}:{...d,links:links(d,q)}
   choose(item)
   setCurrent(row=>putDestination(row,item))
   checks.prices(item,q,online)
   checks.queue(item,q,{online,enabled:!!user?.planEnabled&&auto&&!candidate&&!item.via})
 }
 function clearIntent(){pending.current=null}
 function stopSigning(){
  loginId.current++;setLogin(false);clearIntent()
  if(user?.desktop&&login)api('/auth/cancel',new URLSearchParams()).catch(()=>{})
 }
 const signError=e=>{stopSigning();setMessage(e?.message||authErrors.failed)}
 async function finishLogin(result,a){
   setLogin(false)
   const flow=pending.current
   clearIntent()
   if(flow&&flow.expires>Date.now()){
    const restored=flow.mode||flow.edited?flow.q:restoreProfile(a)
    setCurrent({listArea:flow.listArea||'',q:flow.d||flow.results?.length?flow.q:restored,pick:flow.pick||'',results:flow.results||[],active:flow.d||null})
   }
   if(flow?.flight&&flow.expires>Date.now()&&result.status!=='failed'&&result.status!=='cancelled'){
    setFlight(flow.flight);awayFromPlanner.current=true;setView('flights')
   }
   if(result.status==='failed'||result.status==='cancelled'){
    setMessage(authErrors[result.reason]||authErrors[result.status]);return
   }
   if(!a.signedIn||!a.planEnabled){setMessage(authErrors.identity);return}
   setMessage('')
   if(flow?.mode&&flow.expires>Date.now())await run(flow.mode,flow.q,flow.d,flow.pick,a,flow.alternatives)
 }
 async function poll(){
   const id=++loginId.current;setLogin(true)
   try{
    while(loginId.current===id){
      const status=await api('/auth/desktop-result',new URLSearchParams())
      if(id!==loginId.current)return
      if(status.status!=='pending'){
       const a=await api('/auth/status')
       if(id!==loginId.current)return
       setAccount(a);await finishLogin(status,a);return
      }
      await new Promise(resolve=>setTimeout(resolve,1150))
    }
   }catch(err){if(id===loginId.current)signError(err)}
 }
 // The browser completes OAuth in an isolated tab. Only the server confirms
 // the new session. Never replay a research request across a browser login.
 async function watchBrowserSignIn(id,previous,account){
  try{
   while(id===loginId.current){
    await new Promise(resolve=>setTimeout(resolve,1250))
    if(id!==loginId.current)return
    if(pending.current?.expires<=Date.now())throw Error(authErrors.expired)
    const next=await api('/auth/status')
    if(id!==loginId.current)return
    if(!next.signedIn)continue
    if(previous.activeId===next.activeId&&previous.planEnabled===next.planEnabled&&previous.expiresAt===next.expiresAt)continue
    if(account&&account!=='new'&&next.activeId!==account)throw Error(authErrors.account)
    const review=pending.current?.mode
    if(review)pending.current={...pending.current,mode:null,edited:true}
    setAccount(next)
    await finishLogin({status:'connected'},next)
    if(review&&next.planEnabled)setMessage('Signed in. Review your trip and start research when ready.')
    return
   }
  }catch(error){if(id===loginId.current)signError(error)}
 }
 async function connect(intent,account){
   if(login||busy)return
   close();setMessage('');setFailure(null)
   const id=++loginId.current
   setLogin(true)
   let tab
   try{
    if(!nativeApp())tab=openLoginTab()
    const a=await api('/auth/status')
    if(loginId.current!==id){tab?.close();return}
    const edited=!intent&&JSON.stringify(q)!==JSON.stringify(defaults())
    const flow={results,listArea:account?'':listArea,edited,...(intent||{q,pick,d:active}),expires:Date.now()+600000}
    pending.current=flow
    authorize(a,account||a.activeId,()=>a.desktop?poll():watchBrowserSignIn(id,a,account),signError,()=>loginId.current===id,tab)
   }catch(err){tab?.close();if(loginId.current===id)signError(err)}
 }
 async function run(mode,query=q,d=active,area=pick,auth=user,alternatives=false){
  const issue=validate(query);if(issue){setMessage(issue);return}
  if(!auth?.planEnabled){connect({mode,q:query,d,pick:area,alternatives});return}
  close();setFull(false);setSavedView(false);setMessage('')
  let row=searches.snapshot().current
  if(mode==='prices'){
   checks.queue(d,query,{scope:row.id,online,enabled:true,immediate:true})
   if(online)checks.prices(d,query,true,true,row.id)
   return
  }
  const specific=mode==='itinerary'||mode==='entry'
  const append=mode==='discover'&&alternatives&&!!row.results.length
  const target=specific?keyFor(d,query):''
  const key=mode+'|'+target
  const recent=previousPicks(storage,recordKey(auth))
  const omit=append?distinctCountries(row.results,recent):recent
  const body=researchBody(query,mode,d,area,false,{recent:omit,alternatives})
  // A repeated click opens the original request without using the plan again.
  const duplicate=searches.snapshot().jobs.find(j=>j.key===key&&JSON.stringify(j.body)===JSON.stringify(body))
  if(duplicate){focus(searches.row(duplicate.scope));return}
  if(!specific&&!append&&(row.results.length||row.active||row.recent.length||searches.pending(row.id))){
   row=startSearch(query,{pick:mode==='country'?area:''})
  }
  const scope=row.id
  const label=({entry:'Checking entry for '+d?.name,itinerary:'Planning days in '+d?.name,country:'Comparing cities in '+area,discover:append?'Finding new countries':'Planning routes from '+query.origin})[mode]
  const title=mode==='discover'?'Anywhere':mode==='country'?area:row.title||d?.name
  searches.patch(scope,{title,failure:null,notice:''})
  const show=()=>searches.snapshot().current.id===scope&&!awayFromPlanner.current
  searches.enqueue({
   scope,key,target,label,body,
   request:signal=>api('/api/research',body,signal),
   complete:(res,latest)=>{
    if(!show())searches.patch(scope,{unread:true})
    if(specific){
     const live=latest.viewed.get(target)||latest.results.find(item=>keyFor(item,query)===target)||d
     update(combineTrip(live,res,mode),query,scope)
     return
    }
    const incoming=res.destinations
    if(!Array.isArray(incoming)||!incoming.length)throw Error('No destinations were returned. Try changing your dates or interests.')
    const results=append?appendChoices(latest.results,incoming):incoming
    const added=results.length-latest.results.length
    const notice=append?(added?'Added '+added+(added===1?' destination.':' destinations.'):'No new countries matched. Try adjusting your search.'):''
    searches.patch(scope,{results,notice,listArea:mode==='country'?area:'',...(!latest.active&&{pick:mode==='country'?area:''})})
    if(mode==='discover')setSeen(rememberPicks(storage,recordKey(auth),incoming))
    if(show()&&!latest.active&&!append)goTop(true)
   },
   fail:async(error,latest,signal)=>{
    if(error.status===401||error.status===403)try{
     const a=await api('/auth/status')
     if(signal.aborted)return
     if(recordKey(identity.current)!==recordKey(a)){
      storage.drafts.clear();setAccount(a);setMessage(error.message);return
     }
     setAccount(a)
    }catch{}
    if(signal.aborted)return
    searches.patch(scope,{unread:!show(),failure:{mode,area,alternatives,target,d,message:error.message,planLimit:error.status===429}})
    if(show())goTop(true)
   }
  })
 }
 function cancelTask(job){
  searches.cancel(job.id)
  searches.patch(job.scope,{notice:'Search cancelled.'})
 }
 function removeSearch(row){
  if(!searches.remove(row.id))return
  checks.stopScope(row.id)
  scroll.current.delete(row.id)
  for(const [key,id] of savedOwners.current)if(id===row.id)savedOwners.current.delete(key)
 }
 useEffect(()=>{
  loadFeeds().catch(e=>setMessage(e.message))
  api('/auth/status').then(a=>{
   setAccount(a)
   const u=new URL(location.href)
   if(u.searchParams.has('auth')){
     const result={status:u.searchParams.get('auth'),reason:u.searchParams.get('reason')}
     history.replaceState({},'','/')
     finishLogin(result,a)
     if(!a.desktop&&a.planEnabled&&result.status!=='failed'&&result.status!=='cancelled')setMessage('Sign-in complete. Return to your original Trips tab to continue.')
   }else if(a.desktop&&a.pending)poll()
   else clearIntent()
  }).catch(e=>setMessage(e.message))
  return()=>{loginId.current++;action.current?.abort();searches.reset(defaults());scans.clear()}
 },[])
 useEffect(()=>{
   if(!wegoExpiry)return
   const timer=setTimeout(()=>{loadFeeds().catch(()=>{});setMessage('Your Wego session expired. Reconnect to refresh live prices.')},Math.max(200,wegoExpiry-Date.now()+500))
   return()=>clearTimeout(timer)
 },[wegoExpiry])
 useEffect(()=>{
   if(!user?.expiresAt)return
   const timer=setTimeout(()=>api('/auth/status').then(a=>{if(!a.signedIn){storage.drafts.clear();setAccount(a);setMessage('Session expired. Sign in to resume research.')}}).catch(e=>setMessage(e.message)),Math.max(100,user.expiresAt-Date.now()+500))
   return()=>clearTimeout(timer)
 },[user])
 async function logout(){
  cancel();stopSigning();storage.drafts.clear();clearHistory();close()
  try{
    const res=await api('/auth/logout',new URLSearchParams());setAccount(await api('/auth/status'))
    if(res.revoked===false)setMessage('Signed out locally. Check permissions in ChatGPT settings to revoke access there.')
  }catch(e){setMessage(e.message)}
 }
 const openFlights=(seed=null)=>{
  if(inFlights&&!seed){close();return}
  rememberScroll()
  const fromPlanner=[q.origin,q.adults,q.currency,q.marketOverride,q.start,q.end].join('|')
  if(!flight||seed||fromPlanner!==lastFlightPlanner.current){
   lastFlightPlanner.current=fromPlanner
   const source=seed||active
   setFlight(flightDraft(q,source&&airportFor(source.id)?source:null))
  }
  awayFromPlanner.current=true;setView('flights');setFull(false);setMessage('');close()
 }
 const openSaved=()=>{
  if(isSavedView)return
  rememberScroll();setSavedView(true);setFull(false);setMessage('');close()
 }
 const explore=()=>{
  if(!inFlights&&work.fromSaved){
   const source=searches.row(work.fromSaved)
   if(source){focus(source);return}
  }
  setSavedView(false);setFull(false);close();setCurrent({unread:false})
 }
 const recentOthers=recent.filter(r=>!results.some(v=>keyFor(v,q)===keyFor(r,q)))
 const sessionList=[...results,...recentOthers]
 const list=active?[active,...sessionList.filter(d=>d.id!==active.id)]:results
 const status=checks.forTrip(active,q)
 const backToList=()=>{
  if(work.fromSaved){openSaved();return}
  checks.clearPending();setCurrent({active:null,pick:listArea});setSpotlight(null);setMessage('');goTop(!!results.length)
 }
 const goBack=()=>{startSearch(q);goTop()}
 const showCost=d=>costs(d,q).pins
 const savedCompare=saved.filter(s=>s.q.passport===q.passport&&s.q.residence===q.residence&&s.q.origin===q.origin&&s.q.currency===q.currency&&s.q.adults===q.adults&&s.q.market===q.market).map(s=>s.d)
 const compareItems=isSavedView?savedCompare:sessionList.length?sessionList:savedCompare
 const titles={activity:'Search history',copy:'Copy trip',dates:'When are you going?',brief:'Your travel brief',gallery:active?.name,profile:'Travel preferences',origin:'Flying from',country:'Explore the world',providers:'Price connections',account:'Your account',compare:'Compare trips',info:'About Trips'}
 return <main className={full?'expanded':''}>
  <header>
   <button className="brand" onClick={inFlights||isSavedView||work.fromSaved?explore:reset}><Logo/>Trips</button>
   <nav><button aria-pressed={view==='explore'} onClick={explore}>Explore</button><button aria-pressed={isSavedView} onClick={openSaved}>Saved{saved.length>0&&<span>{saved.length}</span>}</button>
   <button className="navFlights" aria-pressed={inFlights} onClick={()=>openFlights()}>Flights{scanning&&<i aria-label="Scanning flight prices"/>}</button>
   {!inFlights&&compareItems.length>=2&&<button onClick={()=>setModal('compare')}>Compare</button>}</nav>
   <div className="right">
    <ActivityButton history={historyState} checks={checks} open={()=>setModal('activity')}/>
    <button className="circle prefsButton" aria-label="Travel preferences" title="Travel preferences" onClick={()=>setModal('profile')}><SlidersHorizontal/></button>
    <button className="login" disabled={login||!!busy} onClick={()=>user?.signedIn?setModal('account'):connect()}><OpenAiLogo/><span>{login?'Signing in…':user?.signedIn?user.name||'My account':'Sign in with ChatGPT'}</span>{user?.signedIn&&<CaretDown/>}</button>
   </div>
  </header>
  {inFlights?<FlightExplorer draft={flight} setDraft={setFlight} {...{scans,suppliers,connectWego,full,setFull}} rows={flightRows}
   open={setModal} canResearch={!!user?.planEnabled} login={()=>connect({q,pick,d:active,flight})}/>:
  <div className={"body"+(active||results.length||isSavedView?" reading":"")}>
  <div className="panel" ref={panel}>
   <div className="inner">
   <StorageNotice {...storageState}/>
   {!isSavedView&&task&&<div className="searchProgress" role="status">
    <div className="orbitIcon"/><strong>{task===jobs[0]?'':'Queued · '}{task.label}</strong>
    <button className="textLink" onClick={goBack}>New search</button>
    <button className="textLink" onClick={()=>cancelTask(task)}>Cancel</button>
   </div>}
   {!isSavedView&&work.notice&&!active&&<p className="searchStatus" role="status">{work.notice}</p>}
   {!isSavedView&&failure&&<aside className="researchFailure" role="alert">
    <div className="between"><span>{failure.message}</span><button aria-label="Dismiss" onClick={()=>setFailure(null)}><X/></button></div>
    <div className="actions">{failure.planLimit?<Link className="textLink" href={planUsageURL}>ChatGPT plan usage</Link>:<button className="textLink" onClick={()=>run(failure.mode,q,failure.d||active,failure.area,user,failure.alternatives)}><ArrowsClockwise/>{user?.planEnabled?'Try again':'Sign in again'}</button>}
    <button className="textLink" onClick={()=>setModal('country')}><Compass/>Browse destinations</button></div>
   </aside>}
   {isSavedView?<section className="stack fade"><h2>Saved trips</h2>
    {!saved.length&&<><p>Bookmark a place to keep its dates, research and cost breakdown. {localRetention()}.</p><button className="secondary" onClick={explore}>Explore destinations <ArrowRight/></button></>}
    {saved.map(({d,q:query,key})=><div className="saved" key={key}><div className="savedImage"><Cover d={d}/></div><button onClick={()=>openBookmark({q:query,d,key})}><h4>{countryIdentity(d).flag} {d.name}</h4><small>{countryIdentity(d).name} · {d.id}</small><small>{query.origin} · {range(d)} · {costs(d,query).pins}</small></button><button title="Remove trip" aria-label={'Remove '+d.name} onClick={()=>keep(d,query)}><Trash/></button></div>)}
    {saved.length>1&&<small>Compare saved trips with the same origin, party size, currency, market and entry profile.</small>}
    {savedCompare.length>1&&<button className="secondary" onClick={()=>setModal('compare')}><Scales/>Compare saved trips</button>}
    </section>
   :active?<Details exploreFlights={()=>openFlights(active)} onConnect={connectWego} key={work.id+'-'+active.id} q={q} d={active} back={backToList} {...{auto,setAuto,status}}
    initialTab={work.tabs.get(keyFor(active,q))} onTab={name=>setCurrent({tabs:new Map(work.tabs).set(keyFor(active,q),name)})}
    fromSaved={!!work.fromSaved} busy={!!activeTask?.target} stop={()=>checks.stop(jobKey(active,q))}
 {...{keep,isKept,update,online}} open={setModal} refresh={()=>prices(active)} run={mode=>run(mode)} options={active.atlas&&group(active.atlas)} switchTo={p=>country(active.atlas,p)} broader={active.atlas||pick?()=>run('country',q,active,active.atlas||pick):null} canPlan={user?.planEnabled} hasList={!!results.length}/>
   :results.length?<Cards key={work.id} initialOrder={work.order} onOrder={order=>setCurrent({order})} items={results} {...{q,choose,keep,isKept}} openCompare={()=>setModal('compare')} spotlight={setSpotlight} area={listArea} back={goBack} busy={!!task} more={()=>run('discover',q,null,'',user,true)} again={()=>run(listArea?'country':'discover',q,null,listArea)}/>
   :<Form {...{q,change,origin,pick,auto,setAuto,seen,forget}} busy={!!task||login} open={setModal} submit={()=>run(pick?'country':'discover')} planEnabled={user?.planEnabled} clear={reset}/>}
   {!active&&!isSavedView&&recentOthers.length>0&&<section className="recentPlaces">
    <div className="between"><b>Recently explored</b>{compareItems.length>1&&<button className="textLink" onClick={()=>setModal('compare')}>Compare</button>}</div>
    <div>{recentOthers.map(d=><button key={keyFor(d,q)} onClick={()=>choose(d)}><span>{d.name}</span><small>{checks.forTrip(d,q).research?'Researching…':costs(d,q).pins}</small></button>)}</div>
   </section>}
   </div>
  </div>
  <Globe spotlight={spotlight} researching={!!checks.working||!!task&&task===jobs[0]} {...{origin,active,full,country,choose,showCost}} selected={pick} results={list} onFull={()=>setFull(!full)} onSearch={()=>setModal('country')}/>
  </div>}
  <footer><button onClick={()=>setModal('providers')}><PlugsConnected/>{online?connections+(connections===1?' price connection':' price connections'):'Price connections'}</button><UpdateButton/>
  {checks.working&&checks.working!==active?.name&&<span className="backgroundLabel" role="status"><i/>Researching {checks.working}</span>}
  <button className="aboutTrips" onClick={()=>setModal('info')}><Info/>About Trips</button></footer>
  {!!message&&<div className="toast" role="alert"><span>{message}</span>{user?.signedIn&&!user.planEnabled&&<button className="textLink" onClick={()=>connect()}>Allow access</button>}<button aria-label="Dismiss" onClick={()=>setMessage('')}><X/></button></div>}
  {(login||busy.includes('Wego'))&&<div className="working" role="status"><div><div className="spinner"><Logo/></div><h4>{login?'Finish sign-in in your browser':busy}</h4><p>{login?'Review access on OpenAI’s page, then return to Trips.':busy.includes('Wego')?'Approve access on Wego’s website, then return to Trips.':'Your dates and preferences will stay on screen.'}</p><button className="secondary" onClick={login?stopSigning:cancel}>Cancel</button></div></div>}
  {modal&&<Sheet key={modal} wide={['compare','dates','profile','gallery'].includes(modal)} title={titles[modal]} titleAction={modal==='activity'?<NewSearch start={goBack}/>:null} close={close}>
   {modal==='activity'&&<Activity history={historyState} checks={checks} focus={focus} cancel={cancelTask} remove={removeSearch}/>}
   {modal==='copy'&&active&&<CopyTrip d={active} q={q}/>}
   {modal==='dates'&&<Dates q={q} close={close} commit={patch=>{change(patch);close()}}/>}
   {modal==='brief'&&<Brief q={q} area={pick} recent={pick?[]:seen} planEnabled={user?.planEnabled} submit={()=>{close();run(pick?'country':'discover')}}/>}
   {modal==='gallery'&&active&&<Gallery d={active} q={q}/>}
   {modal==='origin'&&<Picker from select={a=>{change({origin:a.id,originName:a.name});close()}}/>}
   {modal==='country'&&<Picker origin={q.origin} select={country}/>}
   {modal==='profile'&&<Profile q={q} saved={saved} commit={data=>{
    const issue=validate({...defaults(),passport:data.passport,residence:data.residence})
    if(issue){close();setMessage(issue);return}
    persist(user,data);close()
    if(inFlights)setFlight(f=>({...f,marketOverride:data.marketOverride||''}))
    if(JSON.stringify(preferences(data))===JSON.stringify(preferences(q)))return
    if(JSON.stringify(preferences(data))===JSON.stringify(preferences({...q,marketOverride:data.marketOverride}))){
      setQ(data);return
    }
    // Disabling personal context must also retire queued requests that still
    // contain it. Opening an older exploration must not re-enable sharing.
    if(data.usePersonalContext!==q.usePersonalContext||data.personalContext!==q.personalContext){
     searches.cancelWhere(job=>!!job.body.usePersonalContext)
     for(const item of historyState.rows){
      if(item.q.usePersonalContext)checks.stopScope(item.id)
      searches.patch(item.id,{q:{...item.q,personalContext:data.personalContext,usePersonalContext:data.usePersonalContext}})
     }
    }
    const fields={failure:null,notice:'',viewed:new Map(),recent:[]}
    if(active||results.length){
      const entryChanged=data.passport!==q.passport||data.residence!==q.residence
      const pricesChanged=data.market!==q.market||data.style!==q.style
      const refresh=d=>{
       const next={...d}
       delete next.researchedAt;delete next.partnerTime
       delete next.days;delete next.planNote;delete next.planKind
       if(entryChanged){delete next.tradeoff;delete next.why;delete next.routeReason}
       if(entryChanged||pricesChanged){
         next.costs={...d.costs};next.entered={...d.entered}
         if(entryChanged){delete next.visa;delete next.visaFee;delete next.visaUrl;delete next.entryStatus;delete next.entryCheckedAt;delete next.costs.visa;delete next.entered.visa}
         if(pricesChanged){
          delete next.costs.hotel;delete next.costs.flight
          delete next.quotes;delete next.sourcesStatus;delete next.note
          next.links=links(d,data)
         }
       }
       return next
      }
      if(active){
       fields.active=refresh(active)
       fields.viewed.set(keyFor(active,data),fields.active)
      }
      fields.results=results.map(refresh)
      fields.listArea=listArea;fields.pick=pick;fields.title=work.title
    }
    if(task||active||results.length||recent.length)startSearch(data,fields)
    else setCurrent({...fields,q:data})
    if(active||results.length)setMessage('Preferences updated. Run research again to update previous recommendations.')
   }}/>}
   {modal==='providers'&&<Connections wego={wego} onConnect={connectWego} providers={suppliers} desktop={user?.desktop}/>}
   {modal==='compare'&&<Compare items={compareItems} q={q} select={d=>{const stored=saved.find(s=>s.d===d);if(stored&&(!sessionList.length||isSavedView))openBookmark(stored);else choose(d)}}/>}
   {modal==='account'&&<section className="stack"><h4>{user?.name||'ChatGPT'}</h4><p>{user?.planEnabled?'Connected to your ChatGPT plan.':'Signed in. Enable plan access to research trips.'} Your sign-in doesn’t share ChatGPT conversations or memory. Choose which travel context to include in Travel preferences.</p>
   <ResearchToggle {...{auto,setAuto}}/><small>When enabled, a new map selection uses one ChatGPT plan request after a short pause. Your trip details and preferences are included.</small>
   <small>Saved preferences and trips · {localRetention()}</small>
   <small>Personal context · {q.usePersonalContext&&q.personalContext?.trim()?'Included with research':'Off'}</small>
   {!!seen.length&&<button className="textLink" onClick={forget}>Forget recent suggestions ({seen.length})</button>}
   <Link href={planUsageURL}>ChatGPT plan usage</Link>
   <button className="secondary" onClick={()=>setModal('profile')}><Passport/>Travel preferences</button>
   {!user?.planEnabled&&<button className="primary" onClick={()=>connect()}>Allow plan usage</button>}
   <button className="secondary" onClick={()=>{storage.drafts.clear();clearHistory();connect({q:defaults(),results:[]},'new')}}>Use another ChatGPT account</button>
   {user?.accounts?.filter(x=>x.id!==user.activeId).map(x=><button key={x.id} className="secondary" onClick={()=>{storage.drafts.clear();clearHistory();connect({q:defaults(),results:[]},x.id)}}>Sign in as {x.label}</button>)}
   <button className="secondary" onClick={logout}><SignOut/>Sign out</button></section>}
   {modal==='info'&&<section className="stack"><p>Trips uses your airport, dates and travel preferences to ask ChatGPT for a worldwide shortlist. Shift dates together up to your chosen flexibility. Searches use your ChatGPT plan allowance. Access depends on your account.</p><p>Pick a country to price a gateway on your exact dates. Connected services receive a separate search for the group. A research estimate may use seasonal rates. Confirm availability and entry rules before booking.</p><p>Trips uses Unsplash, Wikimedia and partner photos when available. Photo lookups can share place names and approximate destination coordinates with Wikimedia. 3D walks share the selected destination and up to two sight names with Apple Maps. Walking directions, imagery and 3D coverage vary by city. Opening Street View sends the selected coordinates to Google.</p><p>Satellite imagery from NASA Black Marble and Solar System Scope, with custom lighting and cloud motion. Boundaries from Natural Earth are indicative.</p><Link href="https://www.solarsystemscope.com/textures/">Solar System Scope</Link><Link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Link><Link href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/">NASA Earth Observatory</Link></section>}
  </Sheet>}
 </main>
}
storage.initialize(window).then(()=>createRoot(document.getElementById('root')).render(<Main/>))
