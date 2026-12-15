import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {JSDOM,VirtualConsole} from 'jsdom'
import {addMonths,calendarGrid,durationLabel,exactTrip,flexibleTrip,initialDuration,selectRange,timingLabel} from './dates.mjs'

test('calendar arithmetic preserves leap years and counts civil days across DST boundaries',()=>{
 assert.equal(addMonths('2027-01-31',1),'2027-02-28')
 assert.equal(addMonths('2028-01-31',1),'2028-02-29')
 assert.equal(addMonths('2028-02-29',12),'2029-02-28')
 assert.equal(addMonths('2026-12-25',2),'2027-02-25')
 const feb=calendarGrid('2028-02')
 assert.equal(feb.length,42)
 assert.equal(feb[0],null)
 assert.equal(feb[1],'2028-02-01')
 assert.equal(feb.filter(Boolean).length,29)
 const q={start:'2027-03-07',end:'2027-03-21',flex:7}
 assert.deepEqual(initialDuration(q),{unit:'weeks',count:2})
 assert.equal(durationLabel(q),'14 nights · ±7 days')
 assert.equal(timingLabel(q),'7 Mar – 21 Mar 2027')
})

test('flexible month selection clips at today and anchors provider checks inside exact bounds',()=>{
 const jan=flexibleTrip({from:'2027-01',to:'2027-01',unit:'weeks',count:2},'2026-12-28')
 assert.deepEqual(jan,{
  start:'2027-01-16',end:'2027-01-30',flex:15,
  timing:{firstDeparture:'2027-01-01',lastDeparture:'2027-01-31',nights:14,unit:'weeks',count:2}
 })
 assert.equal(durationLabel(jan),'2 weeks')
 assert.equal(timingLabel(jan),'Jan 2027')
 const clipped=flexibleTrip({from:'2026-12',to:'2027-01',unit:'months',count:1},'2026-12-16')
 assert.deepEqual(clipped,{
  start:'2027-01-08',end:'2027-02-08',flex:23,
  timing:{firstDeparture:'2026-12-16',lastDeparture:'2027-01-31',nights:31,unit:'months',count:1}
 })
 assert.equal(timingLabel(clipped),'Dec 2026 – Jan 2027')
 assert.equal(durationLabel(clipped),'1 month')
 const short=flexibleTrip({from:'2028-02',to:'2028-02',unit:'months',count:1},'2028-02-10')
 assert.equal(short.start,'2028-02-19')
 assert.equal(short.end,'2028-03-19')
 assert.equal(short.flex,10)
 assert.equal(short.timing.nights,29)
 const todayOnly=flexibleTrip({from:'2027-01',to:'2027-01',unit:'days',count:1},'2027-01-31')
 assert.equal(todayOnly.flex,0)
 assert.equal(todayOnly.end,'2027-02-01')
})

test('date guards reject impossible, missing, excessive and past trips',()=>{
 const today='2027-01-01'
 const q={start:today,end:'2027-01-10',flex:0}
 for(const patch of [{start:'2026-12-31'},{end:'2027-02-29'},{end:today},{end:''},{end:'2028-01-03'},{flex:-1},{flex:1.5},{flex:366}])
  assert.equal(exactTrip({...q,...patch},today),null)
 assert.deepEqual(exactTrip({...q,timing:{}},today),{...q,timing:null})
 const w={from:'2027-02',to:'2027-04',unit:'days',count:4}
 for(const patch of [{from:'2026-12'},{to:'2027-01'},{to:'2028-02'},{to:'2027-19'},{count:0},{count:367},{count:4.2},{unit:'weeks',count:53},{unit:'months',count:13},{unit:'invalid'}])
  assert.equal(flexibleTrip({...w,...patch},today),null)
 assert.deepEqual(selectRange(q,'2027-02-02'),{start:'2027-02-02',end:''})
 assert.deepEqual(selectRange({start:'2027-02-02',end:''},'2027-02-01'),{start:'2027-02-01',end:''})
})

const dir=fileURLToPath(new URL('.',import.meta.url))
const bundled=build({
 stdin:{contents:`import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {Dates} from './dates.jsx'
 createRoot(document.querySelector('main')).render(<Dates q={window.trip} commit={q=>window.chosen=q} close={()=>window.closedPanel=true}/>)`,
 loader:'jsx',resolveDir:dir},bundle:true,write:false,outfile:'dates-test.js',define:{'process.env.NODE_ENV':'"production"'}
}).then(r=>r.outputFiles.find(f=>f.path.endsWith('.js')).text)

async function render(t,{width=1270,trip={start:'2090-01-21',end:'2090-01-28',flex:3}}={}){
 const errors=[],logs=new VirtualConsole()
 logs.on('jsdomError',e=>errors.push(e))
 const dom=new JSDOM('<main></main>',{virtualConsole:logs,pretendToBeVisual:true,runScripts:'outside-only'})
 const w=dom.window,doc=w.document
 Object.assign(w,{innerWidth:width,trip})
 t.after(()=>{dom.window.close();assert.deepEqual(errors,[])})
 const $=selector=>doc.querySelector(selector)
 const all=selector=>[...doc.querySelectorAll(selector)]
 const btn=text=>all('button').find(el=>el.textContent===text)
 const click=async el=>{assert.ok(el);el.click();await wait(18)}
 const key=async(el,key)=>{assert.ok(el);el.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));await wait(18)}
 const input=async(el,value)=>{
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(el,value)
  el.dispatchEvent(new w.Event('input',{bubbles:true}));await wait(18)
 }
 w.eval(await bundled);await wait(65)
 return {w,doc,$,all,btn,click,key,input}
}

test('two calendar months support keyboard navigation, new ranges, custom flexibility, and explicit commit',async t=>{
 const {w,doc,$,all,btn,click,key,input}=await render(t)
 assert.equal(all('.dtMonth').length,2)
 await click($('[data-iso="2090-01-31"]'))
 assert.ok(btn('Apply dates').disabled)
 await key($('[data-iso="2090-01-31"]'),'ArrowRight')
 assert.equal(doc.activeElement.dataset.iso,'2090-02-01')
 await key(doc.activeElement,'ArrowDown')
 assert.equal(doc.activeElement.dataset.iso,'2090-02-08')
 await click(doc.activeElement)
 assert.equal(all('.dtPoint').length,2)
 assert.equal(all('.dtSpan').length,9)
 await click(btn('±7 days'))
 await input($('[aria-label="Flexible days"]'),'9')
 assert.equal(w.chosen,undefined)
 await click(btn('Apply dates'))
 assert.deepEqual(JSON.parse(JSON.stringify(w.chosen)),{start:'2090-01-31',end:'2090-02-08',flex:9,timing:null})
})

test('mobile switches to a single month, allows typed dates and supports Cancel without changing the trip',async t=>{
 const {w,$,all,btn,click,input,key,doc}=await render(t,{width:390})
 assert.equal(all('.dtMonth').length,1)
 await key($('[data-iso="2090-01-31"]'),'ArrowRight')
 assert.equal(doc.activeElement.dataset.iso,'2090-02-01')
 await input($('[aria-label="Departure date"]'),'2090-04-20')
 assert.ok(btn('Apply dates').disabled)
 await input($('[aria-label="Return date"]'),'2090-05-01')
 assert.match($('.dtSummary').textContent,/11 nights/)
 await click(btn('Cancel'))
 assert.equal(w.chosen,undefined)
 assert.equal(w.closedPanel,true)
})

test('duration dial, month range, and direction changes produce a bounded trip',async t=>{
 const {w,$,btn,click,input,key}=await render(t)
 await click(btn('Flexible'))
 await click(btn('Months'))
 await click($('[aria-label="Longer stay"]'))
 assert.equal($('[aria-label="Trip length"]').value,'2')
 await key($('[role="slider"]'),'ArrowLeft')
 assert.equal($('[aria-label="Trip length"]').value,'1')
 await click(btn('Weeks'))
 await input($('[aria-label="Trip length"]'),'53')
 assert.ok(btn('Apply dates').disabled)
 await input($('[aria-label="Trip length"]'),'3')
 await click($('[aria-label="March 2090"]'))
 await click($('[aria-label="January 2090"]'))
 await click(btn('Apply dates'))
 assert.equal(w.chosen.timing.firstDeparture,'2090-01-01')
 assert.equal(w.chosen.timing.lastDeparture,'2090-03-31')
 assert.equal(w.chosen.timing.nights,21)
})
