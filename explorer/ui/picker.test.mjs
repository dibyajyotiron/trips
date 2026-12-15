import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {JSDOM} from 'jsdom'
import {defaults,marketPatch} from './planner.mjs'

// Render just the three components in memory. No server, browser or account is needed.
const {outputFiles} = await build({
  stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
    import {createElement} from 'react'
    import {createRoot} from 'react-dom/client'
    import {flushSync} from 'react-dom'
    import {Picker,Profile,Form} from './extras.jsx'
    const root=createRoot(document.body)
    window.render=(name,props)=>flushSync(()=>root.render(createElement({Picker,Profile,Form}[name],props)))
    window.flush=flushSync
  `},
  outfile:'test.js',write:false,bundle:true,minify:true,define:{'process.env.NODE_ENV':'"production"'},
})
function mount(t){
  const {window:w}=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'})
  t.after(()=>w.close())
  w.eval(outputFiles[0].text)
  const el=selector=>w.document.querySelector(selector)
  const enter=()=>w.flush(()=>el('input').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true})))
  function type(selector,value){
    const target=el(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target),'value').set.call(target,value)
    w.flush(()=>target.dispatchEvent(new w.Event('input',{bubbles:true})))
  }
  return {render:w.render,el,enter,type,click:selector=>w.flush(()=>el(selector).click())}
}

test('city, code and country matches select the displayed gateway',t=>{
  const {render,type,el,click,enter}=mount(t)
  const picked=[]
  render('Picker',{origin:'CCU',select:(country,p)=>picked.push([country,p?.id])})
  for(const [text,key,id] of [
    [' Nce ','France','NCE'],['Nice','France','NCE'],['Lyon','France','LYS'],
    ['France','France','CDG'],['Lyo','France','LYS'],['Monaco','Monaco','NCE'],
    ['Izmir','Turkey','ADB'],['UAE','United Arab Emirates','DXB'],['London Gatwick','United Kingdom','LGW'],
    ['JTR','Greece','JTR'],['HikingNowhere',null,null],
  ]){
    type('input',text)
    if(!key){assert.equal(el('.listRow'),null);continue}
    assert.equal(el('.listRow b').textContent,id,text)
    if(text==='Monaco')assert.match(el('.listRow small').textContent,/Nice, France/)
    click('.listRow')
    enter()
    assert.deepEqual(picked.splice(0),[[key,id],[key,id]],text)
  }
})

test('exclude departure airport on destination searches and keep origin callbacks single-argument',t=>{
  const {render,type,el,click,enter}=mount(t)
  const selected=[]
  const select=(...args)=>selected.push(args)
  render('Picker',{origin:'CDG',select})
  type('input','CDG')
  enter()
  assert.equal(el('.listRow'),null)
  assert.equal(selected.length,0)
  type('input','France')
  click('.listRow')
  assert.equal(selected[0][0],'France')
  assert.equal(selected[0][1].id,'NCE')
  render('Picker',{from:true,select})
  type('input','CDG')
  enter()
  assert.equal(selected[1].length,1)
  assert.equal(selected[1][0].id,'CDG')
})

test('profile edits preserve custom and asynchronously restored search preferences',t=>{
  const {render,type,el,click}=mount(t)
  const q={...defaults(),style:'Boutique',passport:'Canada',residence:'Ireland',interests:['Museums'],weather:'Cold'}
  let result
  const commit=data=>{result=data}
  render('Profile',{q,commit})
  assert.equal(el('.profile select').value,'Boutique')
  assert.equal(el('[aria-pressed=true]').textContent,'Museums')
  type('[data-focus]','Spain')
  const restored={...q,notes:'Rail day trips',budget:7000,flex:6,market:'AE'}
  render('Profile',{q:restored,commit})
  click('.primary')
  assert.deepEqual({...result},{...restored,passport:'Spain'})
})

test('booking market follows departure, supports a manual country, and can switch back to Auto',t=>{
  const {render,el,click}=mount(t)
  const q={...defaults(),origin:'DXB',originName:'Dubai',...marketPatch('DXB'),passport:'India',residence:'France'}
  let result
  render('Profile',{q,commit:data=>{result=data}})
  const select=el('select[aria-label="Booking market"]')
  assert.equal(select.value,'')
  assert.equal(select.options[0].textContent,'Auto · AE')
  assert.match(el('.marketHelp').textContent,/United Arab Emirates/)
  assert.ok(select.options.length>200)
  const choose=code=>{
    select.value=code
    const w=select.ownerDocument.defaultView
    w.flush(()=>select.dispatchEvent(new w.Event('change',{bubbles:true})))
    click('.primary')
  }
  choose('JP')
  assert.deepEqual({...result},{...q,market:'JP',marketOverride:'JP'})
  click('.marketHelp button')
  click('.primary')
  assert.deepEqual({...result},q)
})

test('offline browse is independent of the sign-in and research action',t=>{
  const {render,click,el}=mount(t)
  const q={...defaults(),notes:'',weather:'Any',interests:[]}
  const opened=[]
  render('Form',{q,origin:{name:'Kolkata'},planEnabled:false,open:key=>opened.push(key),submit:()=>opened.push('submit')})
  assert.equal(el('#wish').value,'')
  assert.doesNotMatch(el('form').textContent,/warm|beaches|nightlife/i)
  click('.caption button')
  assert.deepEqual(opened,['country'])
})
