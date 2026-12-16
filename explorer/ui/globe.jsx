import React,{useEffect,useRef,useState} from 'react'
import { Plus,Minus,CrosshairSimple,Sun,SunHorizon,MoonStars,MagnifyingGlass,ArrowsOutSimple,ArrowsInSimple } from '@phosphor-icons/react'
import { cart,rotate,coordinates,curve,geography,renderer,clamp,routeView,overview,flight,drawCountries } from './map.mjs'
import {layoutPins} from './labels.mjs'
import {countryIdentity,pinCaption} from './map-countries.mjs'
import {mapBases,frameBases} from './regional-map.mjs'
import './globe-motion.css'
import './regional-map.css'

const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
const homeView=p=>overview(p,[])
const placeKey=p=>p?[p.id,p.lat,p.lng].join(':'):''
const smooth=t=>t*t*(3-2*t)

// A sparse, deterministic field of stars. Keep it on a separate surface so
// the globe shader can stay truly transparent beyond the limb.
function drawSky(c,w,h,ratio){
 const sky=c.getContext('2d')
 sky.setTransform(ratio,0,0,ratio,0,0)
 let seed=346
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 for(let i=0;i<w*h/600;i++){
  const a=rand()**3, x=rand()*w, y=rand()*h
  const tone=rand()<.15?'255,226,193':'205,223,248'
  if(a>.92){
   const glow=sky.createRadialGradient(x,y,0,x,y,3)
   glow.addColorStop(0,'rgba('+tone+',.19)');glow.addColorStop(1,'rgba('+tone+',0)')
   sky.fillStyle=glow;sky.fillRect(x-3,y-3,6,6)
  }
  sky.fillStyle='rgba('+tone+','+(.12+a*.56)+')'
  sky.beginPath();sky.arc(x,y,.31+a*.49,0,Math.PI*2);sky.fill()
 }
}

// Rotate three inclined paths through 3D space while the search runs.
// These are unlabelled orbits, separate from the actual destination routes.
const orbits=[[-.46,.29],[.57,.44],[-.93,-.57]].map(([roll,tilt],i)=>{
 const radius=1.085+.035*i
 return Array.from({length:161},(_,j)=>{
  const phi=j*Math.PI/80
  const a=radius*Math.cos(phi), b=radius*Math.sin(phi)*Math.sin(tilt)
  return [a*Math.cos(roll)-b*Math.sin(roll),a*Math.sin(roll)+b*Math.cos(roll),radius*Math.sin(phi)*Math.cos(tilt)]
 })
})
function drawOrbits(ctx,cx,cy,r,time,intensity){
 ctx.save()
 ctx.translate(cx,cy);ctx.lineCap='round'
 for(const [i,ring] of orbits.entries()){
  const phase=(time/(6500+i*1800)+i*.31)%1
  ctx.strokeStyle=i===1?'#fffdfa':'#ffd294'
  for(let n=1;n<ring.length;n++){
   const [x,y,z]=ring[n]
   if(z<0&&x*x+y*y<1)continue
   const age=(phase-n/160+1)%1
   const pulse=Math.pow(1-age,13)
   ctx.globalAlpha=(.084+pulse*.81)*intensity
   ctx.lineWidth=.68+pulse*.74
   ctx.beginPath();ctx.moveTo(ring[n-1][0]*r,ring[n-1][1]*r);ctx.lineTo(x*r,y*r);ctx.stroke()
  }
 }
 ctx.restore()
}

function drawRoute(ctx,points,focused,muted,phase,reveal){
 const limit=(points.length-1)*reveal
 ctx.save()
 ctx.beginPath()
 let pen=false
 for(let j=0;j<=limit;j++){
  const q=points[j]
  if(q.inFront)pen?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y)
  pen=q.inFront
 }
 ctx.lineJoin='round';ctx.lineCap='round'
 ctx.strokeStyle=focused?'#ffdda6':muted?'#fff9e846':'#fff1cdca'
 ctx.lineWidth=focused?1.55:muted?.8:1.06
 ctx.shadowColor='#140c02bd';ctx.shadowBlur=3
 ctx.stroke()
 if(phase!=null){
  const at=phase*(points.length-1)
  const i=Math.floor(at),a=points[i],b=points[i+1]
  if(a?.inFront&&b?.inFront&&at<limit){
   // Orient the aircraft along its local, projected great-circle tangent.
   // Fade it into the departure and arrival markers at either end.
   const dx=b.x-a.x,dy=b.y-a.y
   const speed=Math.hypot(dx,dy)*(points.length-1)
   ctx.globalAlpha=clamp((Math.min(phase,1-phase)*speed-12)/18,0,1)
   ctx.translate(a.x+dx*(at-i),a.y+dy*(at-i))
   ctx.rotate(Math.atan2(dy,dx))
   ctx.shadowColor='#3c2414';ctx.shadowBlur=4
   ctx.fillStyle='#fff7e4'
   ctx.beginPath()
   ctx.moveTo(9,0);ctx.quadraticCurveTo(8,-1.35,5,-1.35)
   for(const [x,y] of [[2,-1.35],[-2,-8],[-3.55,-8],[-1.8,-1.35],[-6,-1],[-7.6,-3.25],[-8.7,-3.25],[-8,0],[-8.7,3.25],[-7.6,3.25],[-6,1],[-1.8,1.35],[-3.55,8],[-2,8],[2,1.35],[5,1.35]])ctx.lineTo(x,y)
   ctx.quadraticCurveTo(8,1.35,9,0);ctx.fill()
  }
 }
 ctx.restore()
}

export default function Globe({origin,results,active,spotlight=null,researching=false,choose,country,selected,full,onFull,onSearch,showCost,introZoom=1.47}){
 const globe=useRef(),orb=useRef(),lands=useRef(),paths=useRef(),tip=useRef(),stars=useRef(),controls=useRef({}),latest=useRef()
 const [lighting,setLighting]=useState(0)
 const lightModes=[['Daylight',Sun],['Night lights',MoonStars],['Show sunrise',SunHorizon]]
 const [lightLabel,LightIcon]=lightModes[lighting]
 const territory=countryIdentity(spotlight||active||selected)
 const itinerary=mapBases(active,territory.atlas)
 const routeID=itinerary.length?[origin.id,active.id,active.start,active.end,...itinerary.map(p=>p.name)].join('|'):''
 const [tour,setTour]=useState(null)
 const regional=!!routeID&&tour?.id===routeID&&!spotlight
 useEffect(()=>{setTour(null)},[routeID])
 const focus=regional?itinerary[tour.index]:spotlight||active
 const routes=regional?'local:'+itinerary.map(placeKey).join('|'):results.map(placeKey).join('|')
 const places=regional?itinerary.map((p,i)=>({p,name:p.name,atlas:territory.atlas,flag:String(i+1),line:p.dates})):
  [origin,...results].map(p=>({...pinCaption(p),p}))
 const visit=index=>{
  const stop=itinerary[index]
  if(!stop)return
  setTour({id:routeID,index})
  controls.current.track({lon:stop.lng,lat:stop.lat,zoom:8})
 }
 const choices=[...new Set(places.slice(1).map(d=>d.atlas).filter(Boolean))]
 latest.current={origin:regional?itinerary[0]:origin,results:regional?itinerary.slice(1):results,regional,focus,country,selected:territory.atlas,choices,lighting,researching,routes}
 useEffect(()=>{
  let frame=0,hold=0,closed=false,inView=true,drag=null,hover='',r=0,cx=0,cy=0,last=0
  let intro=!reduced()&&!results.length&&!researching,started=0,journey=null,preview=null
  let view=overview(origin,results),zoom=view.zoom,glow=.12,grid=0
  let routeKey=null,tracks=[],routeTime=0,sceneKey='',sceneTime=0
  let drift=true,idleSince=0,idleTime=0,idleLon=view.lon
  const outer=globe.current,world=orb.current,lines=paths.current,ctx=lines.getContext('2d'),tooltip=tip.current
  const geo=geography()
  const layer=lands.current,ink=layer.getContext('2d')
  let boundaryKey='',hoverPin='',tipPosition=null
  const overlays=[...outer.querySelectorAll('.mapTop,.mapTools,.mapHint')]
  const queue=()=>{if(!frame&&!closed&&!document.hidden&&inView)frame=requestAnimationFrame(draw)}
  let gpu,fallback
  function load(){
   try{gpu=renderer(world,geo,queue)}catch(error){console.warn('Using map fallback',error.message)}
   sceneKey='';queue()
  }
  function lost(e){e.preventDefault();gpu=null;intro=false;queue()}
  world.addEventListener('webglcontextlost',lost);world.addEventListener('webglcontextrestored',load)
  load()
  intro=!!gpu&&intro
  drift=intro
  let home=view
  if(intro){
   view={lon:home.lon-21,lat:clamp(home.lat+3,-73,73),zoom:introZoom}
   glow=-2.3
  }
  let begin=view
  const cmd=controls.current
  function clear(){hover='';hoverPin='';tooltip.hidden=true;tipPosition=null;queue()}
  cmd.inspect=(item,atlas)=>{
   clear()
   if(item){hover=atlas;hoverPin=item.id}
  }
  function stop(){
   drift=false;journey=null;intro=false;zoom=view.zoom;preview=null
  }
  function fly(dest){
   drift=false;intro=false
   journey={...flight(view,dest),start:0}
   zoom=dest.zoom;clear()
  }
  cmd.track=p=>{preview=null;fly(p)}
  cmd.frame=(p,empty)=>{
   if(intro&&!idleSince&&empty){
    // A stored profile can finish loading while the textures decode.
    // Start above the restored airport without abandoning the opening.
    home=p;idleLon=p.lon
    view=begin={lon:p.lon-21,lat:clamp(p.lat+3,-73,73),zoom:introZoom}
   }else cmd.track(p)
  }
  cmd.preview=p=>{
   if(p){
    if(!preview)preview=journey?journey.at(1):intro?home:{...view,zoom}
    fly(p)
   }else if(preview)cmd.track(preview)
  }
  cmd.zoom=f=>{
   const next=clamp(zoom*f,.68,8)
   stop();zoom=next;clear()
  }
  cmd.queue=queue
  function draw(t){
   frame=0;clearTimeout(hold)
   if(closed||document.hidden||!inView)return
   const {origin,focus,results,selected,choices,lighting,researching,routes,regional}=latest.current
   const dt=Math.min(64,t-last||16);last=t
   const noMotion=reduced()
   const w=outer.clientWidth,h=outer.clientHeight,ratio=Math.min(window.devicePixelRatio||1,1.85)
   if(!w||!h)return
   let moving=false
   const k=noMotion?1:1-Math.exp(-dt/168)
   if(intro){
    // Start when the photographs are decoded. All controls remain live
    // and taking the map in hand immediately cancels the opening shot.
    if(!started)started=t
    const ready=gpu?.ready||t-started>1200
    if(!ready&&!noMotion){hold=setTimeout(queue,48);return}
    if(!idleSince)idleSince=t
    const s=noMotion||lighting||researching?1:clamp((t-idleSince)/3250,0,1)
    const p=smooth(s)
    view={lon:begin.lon+(home.lon-begin.lon)*p,lat:begin.lat+(home.lat-begin.lat)*p,zoom:begin.zoom+(1-begin.zoom)*p}
    glow=-2.3+2.42*smooth(Math.pow(s,.73))
    intro=s<1;moving=intro
   }else if(journey){
    if(!journey.start)journey.start=t
    const elapsed=noMotion?1:(t-journey.start)/journey.duration
    view=journey.at(elapsed)
    if(elapsed>=1)journey=null
    else moving=true
   }else{
    const diff=zoom-view.zoom
    if(Math.abs(diff)>.0002){view.zoom+=diff*k;moving=true}else view.zoom=zoom
    if(drift&&!drag&&!hover&&!noMotion){
     idleTime+=dt
     view.lon=idleLon+Math.sin(idleTime*.000093)*6
    }
   }
   if(!intro){
    const light=lighting===1?1.95:lighting===2?-2.3:researching?-.65:.12
    if(Math.abs(light-glow)>.001){glow+=(light-glow)*k;moving=true}else glow=light
   }
   const desired=researching?1:0
   if(Math.abs(desired-grid)>.001){grid+=(desired-grid)*k;moving=true}else grid=desired
   for(const c of [world,lines,layer]){
    if(c.width!==Math.round(w*ratio)||c.height!==Math.round(h*ratio)){
     c.width=Math.round(w*ratio);c.height=Math.round(h*ratio);sceneKey='';boundaryKey=''
    }
   }
   if(stars.current.width!==world.width||stars.current.height!==world.height){
    const c=stars.current;c.width=world.width;c.height=world.height
    drawSky(c,w,h,ratio)
   }
   outer.classList.toggle('dense',results.length>1&&(w<390||w<500&&h<330))
   const compact=w<580||h<470
   r=Math.min(w*(compact?.425:.441),h*(compact?.415:.428))*view.zoom
   cx=w*.501;cy=h*(compact?.49:.51)
   const project=vec=>{
    const [x,y,z]=rotate(vec,view.lon,view.lat)
    return {x:cx+x*r,y:cy-y*r,z,inFront:z>0||x*x+y*y>1}
   }
   const visible=p=>p.z>.03&&p.x>0&&p.x<w&&p.y>0&&p.y<h
   ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h)
   if(gpu){
    // The orbital paths move on a separate transparent canvas. Avoid
    // resampling the entire planet every time a plane advances.
    const state=[w,h,view.lon,view.lat,r,hover,selected,glow,grid,gpu.ready].join('|')
    if(state!==sceneKey||(!noMotion&&t-sceneTime>=110)){
     gpu.draw(w,h,cx,cy,r,view.lon,view.lat,selected,noMotion?0:t,glow,grid,hover)
     sceneTime=t;sceneKey=state
    }
   }
   const geographyKey=[w,h,view.lon,view.lat,r,selected,hover,...choices,!!gpu].join('|')
   if(geographyKey!==boundaryKey){
    ink.setTransform(ratio,0,0,ratio,0,0);ink.clearRect(0,0,w,h)
    if(!gpu){
     fallback??=geo.lines.map(points=>points.map(([lng,lat])=>cart({lng,lat})))
     const grad=ink.createRadialGradient(cx+r*.47,cy-r*.61,0,cx,cy,r)
     grad.addColorStop(0,'#40688a');grad.addColorStop(.95,'#0d1a2f');grad.addColorStop(1,'#6d9bc0')
     ink.fillStyle=grad;ink.beginPath();ink.arc(cx,cy,r,0,2*Math.PI);ink.fill()
     ink.lineWidth=.8;ink.strokeStyle='#b3cce6';ink.beginPath()
     for(const part of fallback){let pen=false;for(const v of part){const p=project(v);if(p.z>0)pen?ink.lineTo(p.x,p.y):ink.moveTo(p.x,p.y);pen=p.z>0}}ink.stroke()
    }
    drawCountries(ink,{cx,cy,r,lon:view.lon,lat:view.lat,choices,selected,hover,fallback:!gpu})
    boundaryKey=geographyKey
   }
   if(grid>0)drawOrbits(ctx,cx,cy,r,noMotion?0:t,grid)
   const key=placeKey(origin)+'|'+routes+'|'+placeKey(focus)
   if(routeKey!==key){
    routeKey=key;routeTime=t
    tracks=regional?results.map((p,i)=>({id:p.id,points:curve(i?results[i-1]:origin,p)})):
      origin.unmapped?[]:results.filter(p=>origin.id!==p.id)
      .map(p=>({id:p.id,points:curve(origin,p)}))
      .sort((a,b)=>Number(a.id===focus?.id)-Number(b.id===focus?.id))
   }
   const elapsed=t-routeTime
   for(const [i,track] of tracks.entries()){
    if(regional){
     // Schematic connections between stays, not flight paths or navigation.
     const progress=noMotion?1:smooth(clamp((elapsed-i*120)/450,0,1))
     ctx.save();ctx.setLineDash([4,4])
     drawRoute(ctx,track.points.map(project),true,false,null,progress)
     ctx.restore()
     if(progress<1)moving=true
     continue
    }
    const hot=focus?.id===track.id
    const lead=focus?hot:Math.floor(elapsed/5500)%tracks.length===i
    const phase=lead&&!noMotion?Math.max(0,elapsed%5500-650)/4850:null
    const reveal=noMotion||!hot?1:smooth(clamp(elapsed/970,0,1))
    drawRoute(ctx,track.points.map(project),hot,!!focus&&!hot,phase,reveal)
   }
   const visiblePins=[]
   for(const [i,item] of [origin,...results].entries()){
    const el=outer.querySelector('[data-pin="'+i+'"]')
    if(!el)continue
    const p=project(cart(item)),hidden=!visible(p)||item.unmapped===true
    if(el.hidden!==hidden)el.hidden=hidden
    if(hidden)continue
    visiblePins.push({...p,el,label:el.querySelector('span'),priority:item.id===hoverPin?3:item.id===focus?.id?2:i===0?1:0})
   }
   // Measure the actual callouts together before writing their positions.
   const bounds=outer.getBoundingClientRect()
   const obstacles=overlays.map(el=>{
    const box=el.getBoundingClientRect()
    return {left:box.left-bounds.left,top:box.top-bounds.top,right:box.right-bounds.left,bottom:box.bottom-bounds.top}
   })
   const measured=visiblePins.map(p=>({...p,width:p.label.offsetWidth,height:p.label.offsetHeight,side:p.el._side}))
   const boxes=layoutPins(measured,w,h,obstacles)
   if(tipPosition&&!tooltip.hidden){
    const [x,y]=tipPosition,tw=tooltip.offsetWidth,th=tooltip.offsetHeight
    const taken=[...obstacles]
    measured.forEach((p,i)=>{
     taken.push({left:p.x-7,right:p.x+7,top:p.y-7,bottom:p.y+7})
     const b=boxes[i]
     if(b)taken.push({left:b.left,right:b.left+p.width,top:b.top,bottom:b.top+p.height})
    })
    const [slot]=layoutPins([{x,y,width:tw,height:th,priority:1}],w,h,taken)
    const left=slot?.left??clamp(x+15,5,Math.max(5,w-tw-5))
    const top=slot?.top??clamp(y-th-12,5,Math.max(5,h-th-5))
    tooltip.style.transform='translate('+left+'px,'+top+'px)'
   }
   measured.forEach(({x,y,el,label,width,height,priority},i)=>{
    const box=boxes[i]
    el.style.transform='translate3d('+x+'px,'+y+'px,0)'
    el.classList.toggle('dotOnly',!box)
    if(!box)return
    el._side=box.side
    label.style.left=(box.left-x)+'px'
    label.style.top=(box.top-y)+'px'
    // Connect each island or city to its label when several sit close
    // together. The stem terminates inside the callout's rounded corner.
    const a=clamp(x,box.left+5,box.left+width-5),b=clamp(y,box.top+5,box.top+height-5)
    const length=Math.hypot(a-x,b-y)
    ctx.lineWidth=1;ctx.strokeStyle=priority>1?'#ffda9ad4':'#fff6e294'
    ctx.beginPath();ctx.moveTo(x+8*(a-x)/length,y+8*(b-y)/length);ctx.lineTo(a,b);ctx.stroke()
   })
   if(!noMotion&&!drag){
    if(moving)queue()
    else if(gpu||results.length||researching)hold=setTimeout(queue,results.length||researching?18:(drift?36:120))
   }
  }
  function point(e){
   const box=outer.getBoundingClientRect()
   return [e.clientX-box.left,e.clientY-box.top]
  }
  function pick(e){
   if(!r)return ''
   const [x,y]=point(e)
   return geo.find(coordinates((x-cx)/r,(cy-y)/r,view.lon,view.lat))
  }
  const pointers=new Map()
  let pinch=null
  function separation(){
   const [a,b]=pointers.values()
   return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))
  }
  function move(e){
   if(drag){
    if(!pointers.has(e.pointerId))return
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    if(pinch){
     zoom=view.zoom=clamp(pinch.zoom*separation()/pinch.distance,.68,8)
     queue();return
    }
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!r||(!drag.moved&&Math.hypot(dx,dy)<4))return
    drag.moved=true
    view.lon=drag.lon-dx*64/r;view.lat=clamp(drag.lat+dy*64/r,-85,85)
    clear();return
   }
   if(intro||journey)return
   const value=pick(e)
   if(hover!==value||tooltip.hidden){
    const {flag,name}=countryIdentity(value)
    tooltip.textContent=[flag,name].filter(Boolean).join(' ')
   }
   hover=value;hoverPin='';tooltip.hidden=!hover||e.pointerType==='touch'
   tipPosition=tooltip.hidden?null:point(e)
   lines.style.cursor=hover?'pointer':'grab';queue()
  }
  function down(e){
   if(e.button!==0||pointers.size>=2)return
   stop()
   lines.setPointerCapture?.(e.pointerId)
   pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
   if(pointers.size===2){
    pinch={distance:separation(),zoom:view.zoom}
    drag.moved=true
   }else drag={x:e.clientX,y:e.clientY,lat:view.lat,lon:view.lon}
   lines.style.cursor='grabbing';clear()
  }
  function up(e){
   if(!drag||!pointers.delete(e.pointerId))return
   pinch=null
   if(pointers.size){
    drag={...pointers.values().next().value,lat:view.lat,lon:view.lon,moved:true}
    return
   }
   const value=!drag.moved&&e.type==='pointerup'?pick(e):null
   drag=null;lines.style.cursor='grab';clear()
   if(value)latest.current.country(value)
  }
  function wheel(e){
   if(window.innerWidth<=820&&!outer.closest('.expanded')&&!e.ctrlKey)return
   e.preventDefault()
   cmd.zoom(Math.exp(-clamp(e.deltaY,-76,76)*.002))
  }
  const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,pointerleave:clear,lostpointercapture:up,wheel}
  for(const [key,fn] of Object.entries(events))lines.addEventListener(key,fn,{passive:false})
  const watcher=new ResizeObserver(queue);watcher.observe(outer);overlays.forEach(el=>watcher.observe(el))
  const intersection=window.IntersectionObserver&&new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;queue()})
  intersection?.observe(outer)
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  motion.addEventListener?.('change',queue)
  document.fonts?.ready?.then(queue)
  document.addEventListener('visibilitychange',queue);queue()
  return ()=>{
   closed=true;watcher.disconnect();intersection?.disconnect()
   motion.removeEventListener?.('change',queue)
   world.removeEventListener('webglcontextlost',lost);world.removeEventListener('webglcontextrestored',load)
   document.removeEventListener('visibilitychange',queue)
   for(const [key,fn] of Object.entries(events))lines.removeEventListener(key,fn)
   cancelAnimationFrame(frame);clearTimeout(hold);gpu?.close()
  }
 },[])
 const first=useRef(true)
 useEffect(()=>{
  if(first.current){first.current=false;return}
  controls.current.frame(regional?frameBases(itinerary):active?routeView(origin,active):overview(origin,results),!active&&!results.length)
 },[placeKey(origin),placeKey(active),routes])
 useEffect(()=>{
  if(!spotlight){controls.current.preview(null);return}
  const timer=setTimeout(()=>controls.current.preview(routeView(origin,spotlight)),125)
  return ()=>clearTimeout(timer)
 },[placeKey(origin),placeKey(spotlight),routes])
 useEffect(()=>{controls.current.queue?.()})
 return <section aria-label="Interactive world map" className="globe" ref={globe}>
  <canvas ref={stars} className="stars"/><canvas ref={orb} className="sphere"/>
  <canvas ref={lands} className="boundaries" aria-hidden="true"/>
  <canvas aria-label="Drag to rotate. Select a country to check prices." ref={paths} className="routes"/>
  {places.map(({p,name,flag,atlas,line},i)=>{
    const cost=regional?p.nights+(p.nights===1?" night":" nights"):i?showCost(p):null
    const value=cost&&cost!==p.id?cost:''
    const info=regional?['Stay '+(i+1),name,line,value].join(' · '):[name,p.name,p.id,i?value:'Origin'].filter(Boolean).join(' · ')
    const inspect=()=>controls.current.inspect(p,atlas),leave=()=>controls.current.inspect(null)
    return <button key={p.id} title={info} aria-label={info} hidden data-pin={i}
      className={'pin '+(regional?'stayPin ':i?'':'home ')+(focus?.id===p.id?'hot':'')}
      onPointerEnter={e=>e.pointerType!=='touch'&&inspect()} onPointerLeave={leave}
      onFocus={inspect} onBlur={leave}
      onClick={()=>{leave();regional?visit(i):i?choose(p):controls.current.track(homeView(origin))}}>
      <i/><span>
       {flag&&<em aria-hidden="true">{flag}</em>}
       <b>{name}</b>
       <small>{!regional&&!i&&<strong aria-hidden="true">↗ </strong>}{line}</small>
       {value&&<small className="mapPrice">{value}</small>}
      </span>
    </button>
  })}
  <output ref={tip} className="mapTip" hidden/>
  <div className="mapTop"><button onClick={onSearch}><MagnifyingGlass/> Find a country</button>
   {routeID?<button className="routeSwitch" aria-pressed={regional} onClick={()=>setTour(regional?null:{id:routeID,index:0})}>
    {regional?'Show flights':'View '+itinerary.length+' stays'}</button>:
    <button onClick={()=>controls.current.track({lon:12,lat:48,zoom:2.8})}>Europe</button>}</div>
  <div className="mapTools">
   <button title={regional?'Fit stays':'Recenter on departure'} aria-label={regional?'Fit stays':'Recenter on departure'} onClick={()=>controls.current.track(regional?frameBases(itinerary):homeView(origin))}><CrosshairSimple/></button>
   <button title={lightLabel} aria-label="Change lighting" onClick={()=>setLighting(value=>(value+1)%lightModes.length)}><LightIcon/></button>
   <button title="Zoom in" aria-label="Zoom in" onClick={()=>controls.current.zoom(1.32)}><Plus/></button><button title="Zoom out" aria-label="Zoom out" onClick={()=>controls.current.zoom(.76)}><Minus/></button>
   <button title="Expand map" aria-label="Toggle full map" onClick={onFull}>{full?<ArrowsInSimple/>:<ArrowsOutSimple/>}</button>
  </div>
  <div className={'mapHint'+(regional?' staySteps':'')}>{regional?<><button aria-label="Previous stay" disabled={!tour.index} onClick={()=>visit(tour.index-1)}>‹</button>
   <span aria-live="polite">{territory.flag} {focus.name} · {tour.index+1}/{itinerary.length}</span>
   <button aria-label="Next stay" disabled={tour.index+1===itinerary.length} onClick={()=>visit(tour.index+1)}>›</button></>:territory.name?<><strong>{territory.flag} {territory.name}</strong><i/>{focus?origin.id+' → '+focus.id:'Selected'}</>:<>Drag to rotate <i/> Select a country for prices</>}</div>
 </section>
}
