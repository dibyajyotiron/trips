import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {JSDOM} from 'jsdom'
import {build} from 'esbuild'

// Drive the real animation loop with a synthetic clock. The WebGL double
// records the uniforms for each draw rather than requiring a desktop window.
const {outputFiles}=await build({
 stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
  import {createElement} from 'react'
  import {createRoot} from 'react-dom/client'
  import {flushSync} from 'react-dom'
  import Globe from './globe.jsx'
  const root=createRoot(document.getElementById('root'))
  window.render=props=>flushSync(()=>root.render(createElement(Globe,props)))
  window.unmount=()=>root.unmount()`},
 bundle:true,minify:true,write:false,loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'}
})
const origin={id:'CCU',name:'Kolkata',lat:22.57,lng:88.36}
const target={id:'ALA',name:'Almaty',lat:43.24,lng:76.92}
function scene(t,reduce=false){
 const {window:w}=new JSDOM('<body><div id="root"></div></body>',{pretendToBeVisual:true,runScripts:'outside-only'})
 t.after(()=>{w.unmount();w.close()})
 const noop=()=>{}
 const ticks=new Map(),state={},frames=[]
 let count=0,time=1
 Object.assign(w,{
  requestAnimationFrame:fn=>{ticks.set(++count,fn);return count},
  cancelAnimationFrame:id=>ticks.delete(id),
  matchMedia:()=>({matches:reduce}),
  ResizeObserver:class{observe(){} disconnect(){}},
  Image:class{width=2;height=2;set src(_){this.onload()}}
 })
 const context=props=>new Proxy(props,{get:(object,k)=>object[k]??noop})
 const xyz=context({
  getParameter:()=>4096,getProgramParameter:()=>true,getShaderParameter:()=>true,
  getUniformLocation:(_,name)=>name,getExtension:()=>null,
  uniform1f:(name,x)=>state[name]=x,uniform2f:(name,x,y)=>state[name]=[x,y],
  drawArrays:()=>frames.push({...state})
 })
 const flat=context({getImageData:()=>({data:[]}),createRadialGradient:()=>({addColorStop:noop})})
 w.HTMLCanvasElement.prototype.getContext=kind=>kind==='webgl'?xyz:flat
 Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get:()=>920})
 Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get:()=>744})
 w.eval(outputFiles[0].text)
 const render=(props={})=>w.render({origin,results:[],showCost:p=>p.id,...props})
 const step=(dt=16)=>{
  time+=dt
  const callbacks=Array.from(ticks.values())
  ticks.clear()
  for(const cb of callbacks)cb(time)
  return frames.at(-1)
 }
 return {w,render,step,ticks}
}

test('launch begins near the night sky, glides out, then transitions into and out of research',t=>{
 const {render,step}=scene(t)
 render()
 const first=step(),middle=step(1600),end=step(1700)
 assert.ok(first.dusk<-2&&end.dusk>0)
 assert.ok(first.radius>middle.radius&&middle.radius>end.radius)
 assert.equal(end.research,0)
 render({researching:true})
 let frame
 for(let i=0;i<26;i++)frame=step(64)
 assert.equal(frame.research,1)
 assert.ok(frame.dusk<0)
 render({active:target,results:[target]})
 for(let i=0;i<26;i++)frame=step(64)
 assert.equal(frame.research,0)
 assert.ok(frame.radius>end.radius)
})

test('reduced motion opens on the settled view and leaves no idle animation frames',t=>{
 const {render,step,ticks,w}=scene(t,true)
 render()
 const settled=step()
 assert.ok(settled.dusk>0)
 assert.equal(settled.drift,0)
 assert.equal(ticks.size,0)
 w.document.querySelector('[aria-label="Zoom in"]').click()
 const zoomed=step()
 assert.ok(zoomed.radius>settled.radius)
 assert.equal(ticks.size,0)
 render({researching:true})
 assert.equal(step().research,1)
 assert.equal(ticks.size,0)
})

test('lighting can return to full night on demand without moving the map',async t=>{
 const {render,step,w}=scene(t,true)
 render()
 const start=step()
 const button=w.document.querySelector('[aria-label="Change lighting"]')
 for(const expected of [1.95,-2.3,.12]){
  button.click()
  await Promise.resolve()
  const frame=step()
  assert.ok(Math.abs(frame.dusk-expected)<1e-8)
  assert.equal(frame.radius,start.radius)
  assert.deepEqual(frame.angles,start.angles)
 }
})

test('AI destination labels retain flags, country and gateway, even without an atlas field',t=>{
 const {render,step,w}=scene(t,true)
 const dxb={id:'DXB',name:'Dubai',country:'UAE',lat:25.2,lng:55.3}
 const vietnam={id:'PQC',name:'Phu Quoc: Ong Lang and Duong Dong',country:'Viet Nam',lat:10.28,lng:103.98}
 const india={id:'GOI',name:'Goa: Panaji, Vagator and Palolem',country:'India',lat:15.46,lng:74.03}
 const sriLanka={id:'CMB',name:'Galle, Unawatuna and Mirissa',country:'Sri Lanka',lat:6.04,lng:80.21}
 const list={origin:dxb,results:[vietnam,india,sriLanka],active:sriLanka}
 render(list)
 const selected=step()
 assert.ok(selected.pick>0)
 const entries=[...w.document.querySelectorAll('.pin')]
 assert.deepEqual(entries.map(el=>el.querySelector('em').textContent),['🇦🇪','🇻🇳','🇮🇳','🇱🇰'])
 assert.deepEqual(entries.map(el=>el.querySelector('b').textContent),['United Arab Emirates','Vietnam','India','Sri Lanka'])
 assert.deepEqual(entries.slice(1).map(el=>el.querySelector('small').textContent),['Phu Quoc · PQC','Goa · GOI','Galle · CMB'])
 assert.match(entries[3].getAttribute('aria-label'),/Galle, Unawatuna and Mirissa/)
 assert.match(w.document.querySelector('.mapHint').textContent,/Sri Lanka.*DXB → CMB/)
 entries[2].focus()
 const hovered=step()
 assert.ok(hovered.hover>0)
 assert.equal(hovered.pick,selected.pick)
 assert.notEqual(hovered.hover,selected.pick)
 entries[2].blur()
 assert.equal(step().hover,0)
 render({...list,active:vietnam})
 assert.notEqual(step().pick,selected.pick)
 render({...list,active:null,spotlight:sriLanka})
 assert.equal(step().pick,selected.pick)
})

test('a hover over a country reveals its flag and a tap returns the exact atlas key',t=>{
 const {render,step,w}=scene(t,true)
 let tapped=null
 render({origin:{...origin,lng:68,lat:23},country:value=>{tapped=value}})
 const {center}=step()
 const canvas=w.document.querySelector('.routes')
 const tip=w.document.querySelector('.mapTip')
 const send=type=>canvas.dispatchEvent(new w.MouseEvent(type,{clientX:center[0],clientY:744-center[1],bubbles:true}))
 send('pointermove')
 assert.ok(step().hover>0)
 assert.equal(tip.textContent,'🇮🇳 India')
 assert.equal(tip.hidden,false)
 send('pointerdown');send('pointerup')
 assert.equal(tapped,'India')
 assert.equal(tip.hidden,true)
})

test('map tours follow the actual stay sequence and restore the active long-haul flight',async t=>{
 const {render,step,w}=scene(t,true)
 const d={...target,id:'MAD',country:'Spain',name:'Madrid',lat:40.42,lng:-3.7,route:{bases:[
  {name:'Madrid',nights:7,start:'2027-02-01',end:'2027-02-08'},
  {name:'Seville',nights:6,start:'2027-02-08',end:'2027-02-14'},
  {name:'Barcelona',nights:8,start:'2027-02-14',end:'2027-02-22'}
 ]}}
 render({active:d,results:[d]})
 const flight=step().radius
 const click=async selector=>{w.document.querySelector(selector).click();await new Promise(f=>setTimeout(f,10));return step()}
 const view=await click('.routeSwitch')
 assert.ok(view.radius>flight)
 assert.equal(w.document.querySelectorAll('.stayPin').length,3)
 assert.match(w.document.querySelector('.staySteps').textContent,/Madrid/)
 await click('[aria-label="Next stay"]')
 assert.match(w.document.querySelector('.staySteps').textContent,/Seville/)
 assert.match(w.document.querySelector('.stayPin.hot').textContent,/6 nights/)
 await click('.routeSwitch')
 assert.equal(w.document.querySelectorAll('.stayPin').length,0)
})
