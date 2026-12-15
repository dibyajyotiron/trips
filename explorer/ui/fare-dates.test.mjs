import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {JSDOM} from 'jsdom'
import {fareDays,farePair} from './fare-dates.mjs'
import {shift,today} from './planner.mjs'

const now='2028-02-19'
const one={tripType:'oneway',start:now}

test('one-way scans ignore stale return fields and clip a ±14-day search to today',()=>{
  const draft={...one,end:'invalid',endMode:'between',startMode:'around',startFlex:14}
  const result=fareDays(draft,now)
  assert.deepEqual(result.inbound,[])
  assert.equal(result.outbound.length,15)
  assert.equal(result.outbound[0],now)
  assert.equal(result.outbound.at(-1),'2028-03-04')
  assert.ok(result.outbound.includes('2028-02-29'))
  assert.equal(fareDays({...draft,start:'2028-03-25',startFlex:15},now).outbound.length,31)
})

test('after excludes the anchor and between includes both endpoints across month and year boundaries',()=>{
  const draft={start:now,startMode:'after',startFlex:3,end:'2028-12-31',endMode:'between',endUntil:'2029-01-02'}
  assert.deepEqual(fareDays(draft,now),{
    outbound:['2028-02-20','2028-02-21','2028-02-22'],
    inbound:['2028-12-31','2029-01-01','2029-01-02']
  })
  assert.deepEqual(fareDays({...one,startMode:'between',start:'2028-02-18',startUntil:'2028-02-20'},now).outbound,
    ['2028-02-19','2028-02-20'])
  assert.deepEqual(fareDays({...one,startMode:'between',startUntil:now},now).outbound,[now])
  assert.equal(fareDays({...one,startMode:'after',startFlex:31},now).outbound.length,31)
})

test('two-leg windows keep only dates with possible itineraries, skipping invalid pairs',()=>{
  const draft={tripType:'return',start:now,startMode:'between',startUntil:'2028-02-24',
    end:now,endMode:'between',endUntil:'2028-02-22'}
  const result=fareDays(draft,now)
  assert.deepEqual(result.outbound,[now,'2028-02-20','2028-02-21'])
  assert.deepEqual(result.inbound,['2028-02-20','2028-02-21','2028-02-22'])
  assert.equal(farePair(now,now),false)
  assert.equal(farePair(now,now,'multi'),true)
  assert.deepEqual(fareDays({tripType:'multi',start:now,end:now},now),{outbound:[now],inbound:[now]})
  assert.equal(farePair(now,shift(now,366)),true)
  assert.equal(farePair(now,shift(now,367)),false)
  assert.deepEqual(fareDays({start:now,end:'2028-02-22'},now),{outbound:[now],inbound:['2028-02-22']})
})

test('invalid, missing, reversed, expired and oversized windows cannot start a scan',()=>{
  for(const patch of [
    {start:''},{start:'2028-02-30'},{start:'2028-02-18'},{startMode:'unknown'},
    {startMode:'between'},{startMode:'between',startUntil:'2028-02-18'},
    {startMode:'between',startUntil:shift(now,31)},{startMode:'after',startFlex:32},
    {startMode:'after',startFlex:0},{startMode:'around',startFlex:16},{startMode:'around',startFlex:1.5},
    {start:'9999-12-31',startMode:'after'},{tripType:'other'},{tripType:'return'},
    {tripType:'return',end:now},{tripType:'multi',end:shift(now,367)}
  ]){
    const result=fareDays({...one,...patch},now)
    assert.ok(result.error,JSON.stringify(patch))
    assert.deepEqual([result.outbound,result.inbound],[[],[]])
  }
})

test('date controls patch individual fields and hide the second leg when switching to one-way',async t=>{
  const bundle=await build({
    stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
      import {createElement} from 'react'
      import {createRoot} from 'react-dom/client'
      import {flushSync} from 'react-dom'
      import {FlightDates} from './fare-dates.jsx'
      const root=createRoot(document.getElementById('host'))
      window.draw=props=>flushSync(()=>root.render(createElement(FlightDates,props)))
      window.flush=flushSync
    `},bundle:true,write:false,outfile:'test.js',define:{'process.env.NODE_ENV':'"production"'}
  })
  const {window:w}=new JSDOM('<div id="host"></div>',{runScripts:'outside-only'})
  t.after(()=>w.close())
  w.eval(bundle.outputFiles[0].text)
  const byLabel=name=>w.document.querySelector('[aria-label="'+name+'"]')
  let draft={tripType:'return',start:shift(today(),4),end:shift(today(),12)}
  const draw=()=>w.draw({draft,change:patch=>{draft={...draft,...patch}}})
  const select=(name,value)=>{
    const field=byLabel(name)
    field.value=value
    w.flush(()=>field.dispatchEvent(new w.Event('change',{bubbles:true})))
    draw()
  }
  draw()
  assert.equal(byLabel('Return date').value,draft.end)
  select('Departure flexibility','around')
  select('Departure flexible days','14')
  w.flush(()=>w.document.querySelector('button').click())
  assert.equal(draft.start,today())
  assert.equal(draft.startFlex,14)
  draft.tripType='multi'
  draw()
  select('Second leg flexibility','between')
  assert.equal(byLabel('Second leg through date').value,shift(draft.end,2))
  draft.tripType='oneway'
  draw()
  assert.equal(byLabel('Second leg date'),null)
  assert.equal(byLabel('Return date'),null)
  assert.equal(fareDays(draft).outbound.length,15)
})
