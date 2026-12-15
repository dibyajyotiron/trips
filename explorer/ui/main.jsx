import React,{useEffect,useState,useRef,useSyncExternalStore} from 'react'
import {storage,localRetention} from './storage.mjs'
import {CopyTrip,StorageNotice} from './privacy.jsx'
import {createRoot} from 'react-dom/client'
import {OpenAiLogo,BookmarkSimple,SlidersHorizontal,Compass,ArrowRight,Check,X,SignOut,ArrowLeft,CaretDown,Info,Trash,ArrowsClockwise,IdentificationCard as Passport,PlugsConnected,Scales} from '@phosphor-icons/react'
import Globe from './globe.jsx'
import {airports,gateways} from './gateways.mjs'
import {api,planUsageURL,read,save,authorize,authErrors,detail,defaults,restoreProfile,today,shift,range,costs,validate,keyFor,links} from './planner.mjs'
import {Sheet,Picker,Profile,Logo,Form,Connections,Details,Cards,Compare,Link} from './extras.jsx'
import {Dates} from './dates.jsx'
import {Brief,Gallery,Cover,ResearchToggle} from './discovery.jsx'
import {useChecks} from './background.jsx'
import {jobKey,combineTrip,researchBody} from './journey.mjs'
import './style.css'
import './voyage.css'
import './reader.css'
import {countryIdentity,shortlistSelection} from './map-countries.mjs'
import {previousPicks, rememberPicks, forgetPicks, withoutContext, restoreSaved} from './search-history.mjs'

const find=id=>airports.find(a=>a.id===id)
const recordKey=auth=>auth?.activeId||'local'
const preferenceFields=['origin','originName','adults','currency','market','style','pace','interests','avoid','weather','passport','residence','usePersonalContext','personalContext']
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
 const [q,setQ]=useState(defaults),[user,setUser]=useState(null),[suppliers,setSuppliers]=useState([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(''),[login,setLogin]=useState(false)
 const [failure,setFailure]=useState(null),[listArea,setListArea]=useState('')
 const [wego,setWego]=useState(false),[wegoExpiry,setWegoExpiry]=useState(null)
 const [modal,setModal]=useState(''),[results,setResults]=useState([]),[active,setActive]=useState(null),[pick,setPick]=useState(''),[full,setFull]=useState(false)
 const [saved,setSaved]=useState([]),[isSavedView,setSavedView]=useState(false)
 // Keep map-only checks while the user moves between the map and shortlist.
 const [seen,setSeen]=useState([])
 const forget=()=>{forgetPicks(storage,recordKey(identity.current));setSeen([])}
 const viewed=useRef(new Map())
 const [spotlight,setSpotlight]=useState(null),[auto,setAutoState]=useState(true)
 const [recent,setRecent]=useState([])
 const clearHistory=()=>{viewed.current.clear();setRecent([]);setSpotlight(null);checks.stop()}
 const setAuto=value=>{
  if(!value)checks.stop()
  setAutoState(value);save(storage,'auto.'+recordKey(identity.current),value)
 }
 const action=useRef(),panel=useRef(),pending=useRef(),loginId=useRef(0),savedRef=useRef([]),identity=useRef(null)
 const origin=find(q.origin)||{id:q.origin,name:q.originName||q.origin,lng:30,lat:22,unmapped:true}
 const online=suppliers.some(s=>s.configured)
 const group=country=>(gateways[country]||[]).filter(d=>d.id!==q.origin)
 const setAccount=a=>{
   const previous=identity.current,changed=recordKey(previous)!==recordKey(a)
   if(changed)clearHistory()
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
 const reset=()=>{cancel();clearHistory();setFailure(null);setListArea('');setSavedView(false);setFull(false);setResults([]);setActive(null);setPick('');setMessage('');close();goTop()}
 const change=next=>{
   cancel();clearHistory()
   setMessage('');setFailure(null)
   setQ(old=>({...old,...next,...(next.start&&!next.end&&next.start>=old.end&&next.start.slice(0,4)!=='9999'?{end:shift(next.start,7)}:{})}))
 }
 const persist=(a,data)=>{if(!save(storage,'prefs.'+recordKey(a),preferences(data)))setMessage('Could not save preferences on this device.')}
 const saveList=items=>{const list=items.map(item=>({...item,q:{...withoutContext(item.q),notes:''}}));savedRef.current=list;setSaved(list);if(!save(storage,'saved.'+recordKey(identity.current),list))setMessage('Could not save this bookmark. Changes will last for this session only.')}
 const isKept=(d,query=q)=>saved.some(s=>s.key===keyFor(d,query))
 const keep=(d,query=q)=>{
   const key=keyFor(d,query)
   saveList(isKept(d,query)?saved.filter(s=>s.key!==key):[{key,d,q:query,withContext:!!query.usePersonalContext},...saved])
 }
 const update=(d,query=q,background=false)=>{
   if(background)setActive(old=>old&&keyFor(old,query)===keyFor(d,query)?d:old)
   else setActive(d)
   setResults(rows=>rows.map(x=>keyFor(x,query)===keyFor(d,query)?d:x))
   const key=keyFor(d,query)
   viewed.current.set(key,d)
   if(d.atlas)setRecent(rows=>[d,...rows.filter(v=>keyFor(v,query)!==key)].slice(0,6))
   if(savedRef.current.some(s=>s.key===key))saveList(savedRef.current.map(s=>s.key===key?{key,d,q:query,withContext:!!query.usePersonalContext}:s))
 }
 const choose=d=>{cancel();checks.clearPending();setSpotlight(null);setPick(d.atlas||listArea);setFailure(null);setFull(false);setSavedView(false);setActive(d);setMessage('');close();goTop(true)}
 const start=label=>{cancel();const controller=new AbortController();action.current=controller;setBusy(label);setMessage('');return controller}
 const finish=c=>{if(action.current===c){action.current=null;setBusy('')}}
 const checks=useChecks({
  merge:(d,query,res,type)=>{
    const live=viewed.current.get(keyFor(d,query))||d
    update(combineTrip(live,res,type),query,true)
  },
  onAuth:async()=>{
   try{
    const a=await api('/auth/status')
    if(recordKey(a)!==recordKey(identity.current)){reset();setQ(defaults())}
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
       if(active&&ready)await prices(active,q,true)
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
   const old=active&&keyFor(active,q)===key?active:viewed.current.get(key)||candidate||(compatible?savedTrip.d:null)
   const item=old?{...old,atlas:name}:{...d,links:links(d,q)}
   choose(item)
   viewed.current.set(key,item)
   setRecent(rows=>[item,...rows.filter(v=>keyFor(v,q)!==key)].slice(0,6))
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
    setListArea(flow.listArea||'');setQ(flow.d||flow.results?.length?flow.q:restored);setPick(flow.pick||'');setResults(flow.results||[]);setActive(flow.d||null)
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
  close();setFull(false);setSavedView(false);setFailure(null)
  if(mode==='prices'){
   checks.queue(d,query,{online,enabled:true,immediate:true})
   if(online)checks.prices(d,query,true,true)
   return
  }
  checks.clearPending()
  if(!['itinerary','entry'].includes(mode))checks.stop()
  const c=start(({prices:'Researching prices, weather and entry',entry:'Checking official entry rules',itinerary:'Planning your days',country:'Comparing cities in '+area,discover:alternatives?'Finding new countries':'Planning routes from '+query.origin})[mode])
  const specific=mode==='itinerary'||mode==='entry'
  const recent=previousPicks(storage,recordKey(auth))
  const body=researchBody(query,mode,d,area,false,{recent:recent.length?recent:seen,alternatives})
  try{
   const res=await api('/api/research',body,c.signal)
   if(c.signal.aborted)return
   if(!specific){
    clearHistory()
    setResults(res.destinations);setActive(null);setListArea(mode==='country'?area:'')
    if(mode==='discover'){
      setPick('')
      setSeen(rememberPicks(storage,recordKey(auth),res.destinations))
    }
   }else update(combineTrip(viewed.current.get(keyFor(d,query))||d,res,mode),query,true)
   goTop(true)
  }catch(e){
   if(c.signal.aborted)return
   if(e.status===401||e.status===403)try{
    const a=await api('/auth/status')
    if(c.signal.aborted)return
    if(recordKey(identity.current)!==recordKey(a)){reset();setAccount(a);setMessage(e.message);return}
    setAccount(a)
   }catch{}
   if(!c.signal.aborted){
    setFailure({mode,area,alternatives,message:e.message,planLimit:e.status===429})
    goTop(true)
   }
  }finally{finish(c)}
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
  return()=>{loginId.current++;action.current?.abort()}
 },[])
 useEffect(()=>{
   if(!wegoExpiry)return
   const timer=setTimeout(()=>{loadFeeds().catch(()=>{});setMessage('Your Wego session expired. Reconnect to refresh live prices.')},Math.max(200,wegoExpiry-Date.now()+500))
   return()=>clearTimeout(timer)
 },[wegoExpiry])
 useEffect(()=>{
   if(!user?.expiresAt)return
   const timer=setTimeout(()=>api('/auth/status').then(a=>{if(!a.signedIn){storage.drafts.clear();reset();setQ(defaults());setAccount(a);setMessage('Session expired. Sign in to resume research.')}}).catch(e=>setMessage(e.message)),Math.max(100,user.expiresAt-Date.now()+500))
   return()=>clearTimeout(timer)
 },[user])
 async function logout(){
  cancel();stopSigning()
  try{
    const res=await api('/auth/logout',new URLSearchParams());storage.drafts.clear();reset();setQ(defaults());setAccount(await api('/auth/status'))
    if(res.revoked===false)setMessage('Signed out locally. Check permissions in ChatGPT settings to revoke access there.')
  }catch(e){setMessage(e.message)}
 }
 const openSaved=()=>{reset();setSavedView(true)}
 const recentOthers=recent.filter(r=>!results.some(v=>keyFor(v,q)===keyFor(r,q)))
 const sessionList=[...results,...recentOthers]
 const list=active?[active,...sessionList.filter(d=>d.id!==active.id)]:results
 const status=checks.forTrip(active,q)
 const backToList=()=>{
  cancel();checks.clearPending();setActive(null);setPick(listArea);setFailure(null);setSpotlight(null);setMessage('');goTop(!!results.length)
 }
 const goBack=()=>{cancel();checks.clearPending();setSavedView(false);setFull(false);setResults([]);setListArea('');setPick('');setActive(null);setFailure(null);setSpotlight(null);goTop()}
 const showCost=d=>costs(d,q).pins
 const savedCompare=saved.filter(s=>s.q.passport===q.passport&&s.q.residence===q.residence&&s.q.origin===q.origin&&s.q.currency===q.currency&&s.q.adults===q.adults&&s.q.market===q.market).map(s=>s.d)
 const compareItems=isSavedView?savedCompare:sessionList.length?sessionList:savedCompare
 const titles={copy:'Copy trip',dates:'When are you going?',brief:'Your travel brief',gallery:active?.name,profile:'Travel preferences',origin:'Flying from',country:'Explore the world',providers:'Price connections',account:'Your account',compare:'Compare trips',info:'About Trips'}
 return <main className={full?'expanded':''}>
  <header>
   <button className="brand" onClick={reset}><Logo/>Trips</button>
   <nav><button aria-pressed={!isSavedView} onClick={goBack}>Explore</button><button aria-pressed={isSavedView} onClick={openSaved}>Saved{saved.length>0&&<span>{saved.length}</span>}</button>
   {compareItems.length>=2&&<button onClick={()=>setModal('compare')}>Compare</button>}</nav>
   <div className="right">
    <button className="circle prefsButton" aria-label="Travel preferences" title="Travel preferences" onClick={()=>setModal('profile')}><SlidersHorizontal/></button>
    <button className="login" disabled={login||!!busy} onClick={()=>user?.signedIn?setModal('account'):connect()}><OpenAiLogo/><span>{login?'Signing in…':user?.signedIn?user.name||'My account':'Sign in with ChatGPT'}</span>{user?.signedIn&&<CaretDown/>}</button>
   </div>
  </header>
  <div className={"body"+(active||results.length||isSavedView?" reading":"")}>
  <div className="panel" ref={panel}>
   <div className="inner">
   <StorageNotice {...storageState}/>
   {!!busy&&!busy.includes('Wego')&&<div className="progressBar" role="status"><div className="orbitIcon"/><div><strong>{busy}</strong><small>{q.adults} adult{q.adults===1?'':'s'} · {q.currency}</small></div><button className="textLink" onClick={cancel}>Cancel</button></div>}
   {failure&&<aside className="researchFailure" role="alert">
    <div className="between"><span>{failure.message}</span><button aria-label="Dismiss" onClick={()=>setFailure(null)}><X/></button></div>
    <div className="actions">{failure.planLimit?<Link className="textLink" href={planUsageURL}>ChatGPT plan usage</Link>:<button className="textLink" onClick={()=>run(failure.mode,q,active,failure.area,user,failure.alternatives)}><ArrowsClockwise/>{user?.planEnabled?'Try again':'Sign in again'}</button>}
    <button className="textLink" onClick={()=>setModal('country')}><Compass/>Browse destinations</button></div>
   </aside>}
   {isSavedView?<section className="stack fade"><h2>Saved trips</h2>
    {!saved.length&&<><p>Bookmark a place to keep its dates, research and cost breakdown. {localRetention()}.</p><button className="secondary" onClick={reset}>Explore destinations <ArrowRight/></button></>}
    {saved.map(({d,q:query,key})=><div className="saved" key={key}><div className="savedImage"><Cover d={d}/></div><button onClick={()=>{reset();setQ(restoreSaved(query,q));setPick(d.atlas||'');choose(d)}}><h4>{countryIdentity(d).flag} {d.name}</h4><small>{countryIdentity(d).name} · {d.id}</small><small>{query.origin} · {range(d)} · {costs(d,query).pins}</small></button><button title="Remove trip" aria-label={'Remove '+d.name} onClick={()=>keep(d,query)}><Trash/></button></div>)}
    {saved.length>1&&<small>Compare saved trips with the same origin, party size, currency, market and entry profile.</small>}
    {savedCompare.length>1&&<button className="secondary" onClick={()=>setModal('compare')}><Scales/>Compare saved trips</button>}
    </section>
   :active?<Details onConnect={connectWego} key={active.id} q={q} d={active} back={backToList} {...{auto,setAuto,status,busy}} stop={()=>checks.stop(jobKey(active,q))}
 {...{keep,isKept,update,online}} open={setModal} refresh={()=>prices(active)} run={mode=>run(mode)} options={active.atlas&&group(active.atlas)} switchTo={p=>country(active.atlas,p)} broader={active.atlas||pick?()=>run('country',q,active,active.atlas||pick):null} canPlan={user?.planEnabled} hasList={!!results.length}/>
   :results.length?<Cards items={results} {...{q,choose,keep,isKept}} openCompare={()=>setModal('compare')} spotlight={setSpotlight} area={listArea} back={goBack} busy={!!busy} alternatives={()=>run('discover',q,null,'',user,true)} again={()=>run(listArea?'country':'discover',q,null,listArea)}/>
   :<Form {...{q,change,origin,pick,auto,setAuto,seen,forget}} busy={!!busy||login} open={setModal} submit={()=>run(pick?'country':'discover')} planEnabled={user?.planEnabled} clear={reset}/>}
   {!active&&!isSavedView&&recentOthers.length>0&&<section className="recentPlaces">
    <div className="between"><b>Recently explored</b>{compareItems.length>1&&<button className="textLink" onClick={()=>setModal('compare')}>Compare</button>}</div>
    <div>{recentOthers.map(d=><button key={keyFor(d,q)} onClick={()=>choose(d)}><span>{d.name}</span><small>{checks.forTrip(d,q).research?'Researching…':costs(d,q).pins}</small></button>)}</div>
   </section>}
   </div>
  </div>
  <Globe spotlight={spotlight} researching={!!checks.working||!!busy&&!busy.includes('Wego')} {...{origin,active,full,country,choose,showCost}} selected={pick} results={list} onFull={()=>setFull(!full)} onSearch={()=>setModal('country')}/>
  </div>
  <footer><button onClick={()=>setModal('providers')}><PlugsConnected/>{online?suppliers.filter(v=>v.configured).length+' price connections':'Price connections'}</button>
  {checks.working&&checks.working!==active?.name&&<span className="backgroundLabel" role="status"><i/>Researching {checks.working}</span>}
  <button className="aboutTrips" onClick={()=>setModal('info')}><Info/>About Trips</button></footer>
  {!!message&&<div className="toast" role="alert"><span>{message}</span>{user?.signedIn&&!user.planEnabled&&<button className="textLink" onClick={()=>connect()}>Allow access</button>}<button aria-label="Dismiss" onClick={()=>setMessage('')}><X/></button></div>}
  {(login||busy.includes('Wego'))&&<div className="working" role="status"><div><div className="spinner"><Logo/></div><h4>{login?'Finish sign-in in your browser':busy}</h4><p>{login?'Review access on OpenAI’s page, then return to Trips.':busy.includes('Wego')?'Approve access on Wego’s website, then return to Trips.':'Your dates and preferences will stay on screen.'}</p><button className="secondary" onClick={login?stopSigning:cancel}>Cancel</button></div></div>}
  {modal&&<Sheet key={modal} wide={['compare','dates','profile','gallery'].includes(modal)} title={titles[modal]} close={close}>
   {modal==='copy'&&active&&<CopyTrip d={active} q={q}/>}
   {modal==='dates'&&<Dates q={q} close={close} commit={patch=>{change(patch);close()}}/>}
   {modal==='brief'&&<Brief q={q} area={pick} recent={pick?[]:seen} planEnabled={user?.planEnabled} submit={()=>{close();run(pick?'country':'discover')}}/>}
   {modal==='gallery'&&active&&<Gallery d={active} q={q}/>}
   {modal==='origin'&&<Picker from select={a=>{change({origin:a.id,originName:a.name});close()}}/>}
   {modal==='country'&&<Picker origin={q.origin} select={country}/>}
   {modal==='profile'&&<Profile q={q} saved={saved} commit={data=>{
    const issue=validate({...defaults(),passport:data.passport,residence:data.residence})
    if(issue){close();setMessage(issue);return}
    persist(user,data);setQ(data);close()
    if(JSON.stringify(preferences(data))===JSON.stringify(preferences(q)))return
    cancel();clearHistory()
    setFailure(null)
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
      cancel()
      if(active){
       const item=refresh(active)
       setActive(item)
       viewed.current.set(keyFor(item,data),item)
      }
      setResults(rows=>rows.map(refresh))
      setMessage('Preferences updated. Run research again to update previous recommendations.')
    }
   }}/>}
   {modal==='providers'&&<Connections wego={wego} onConnect={connectWego} providers={suppliers} desktop={user?.desktop}/>}
   {modal==='compare'&&<Compare items={compareItems} q={q} select={d=>{const stored=saved.find(s=>s.d===d);if(stored&&(!sessionList.length||isSavedView))setQ(restoreSaved(stored.q,q));setSavedView(false);setPick(d.atlas||'');choose(d)}}/>}
   {modal==='account'&&<section className="stack"><h4>{user?.name||'ChatGPT'}</h4><p>{user?.planEnabled?'Connected to your ChatGPT plan.':'Signed in. Enable plan access to research trips.'} Your sign-in doesn’t share ChatGPT conversations or memory. Choose which travel context to include in Travel preferences.</p>
   <ResearchToggle {...{auto,setAuto}}/><small>When enabled, a new map selection uses one ChatGPT plan request after a short pause. Your trip details and preferences are included.</small>
   <small>Saved preferences and trips · {localRetention()}</small>
   <small>Personal context · {q.usePersonalContext&&q.personalContext?.trim()?'Included with research':'Off'}</small>
   {!!seen.length&&<button className="textLink" onClick={forget}>Forget recent suggestions ({seen.length})</button>}
   <Link href={planUsageURL}>ChatGPT plan usage</Link>
   <button className="secondary" onClick={()=>setModal('profile')}><Passport/>Travel preferences</button>
   {!user?.planEnabled&&<button className="primary" onClick={()=>connect()}>Allow plan usage</button>}
   <button className="secondary" onClick={()=>{reset();setQ(defaults());connect({q:defaults(),results:[]},'new')}}>Use another ChatGPT account</button>
   {user?.accounts?.filter(x=>x.id!==user.activeId).map(x=><button key={x.id} className="secondary" onClick={()=>{reset();setQ(defaults());connect({q:defaults(),results:[]},x.id)}}>Sign in as {x.label}</button>)}
   <button className="secondary" onClick={logout}><SignOut/>Sign out</button></section>}
   {modal==='info'&&<section className="stack"><p>Trips uses your airport, dates and travel preferences to ask ChatGPT for a worldwide shortlist. Shift dates together up to your chosen flexibility. Searches use your ChatGPT plan allowance. Access depends on your account.</p><p>Pick a country to price a gateway on your exact dates. Connected services receive a separate search for the group. A research estimate may use seasonal rates. Confirm availability and entry rules before booking.</p><p>Trips uses Unsplash, Wikimedia and partner photos when available. Photo lookups can share place names and approximate destination coordinates with Wikimedia. 3D walks share the selected destination and up to two sight names with Apple Maps. Walking directions, imagery and 3D coverage vary by city. Opening Street View sends the selected coordinates to Google.</p><p>Satellite imagery from NASA Black Marble and Solar System Scope, with custom lighting and cloud motion. Boundaries from Natural Earth are indicative.</p><Link href="https://www.solarsystemscope.com/textures/">Solar System Scope</Link><Link href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Link><Link href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/">NASA Earth Observatory</Link></section>}
  </Sheet>}
 </main>
}
storage.initialize(window).then(()=>createRoot(document.getElementById('root')).render(<Main/>))
