import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cellKey} from './fare-search.mjs'
import {activeFilters,flightInventory} from './flight-filters.mjs'

// Synthetic schedules. No network, user profile or system clock required.
const first={origin:'CDG',destination:'LHR',start:'2036-04-12',tripType:'oneway',market:'FR',currency:'EUR',adults:2}
const second={...first,start:'2036-04-13'}
function leg(t,{from=t.origin,to=t.destination,date=t.start,via=[],...changes}={}){
 return {from,to,departure:date+'T09:00',arrival:date+'T09:30',minutes:90,airlines:['Sample Air'],
  stops:via.length,via,...changes}
}
function price(t,total,changes={}){
 return {...t,kind:'flight',sourceType:'public',provider:'Wego',seller:'Agency A',total,
  oneWay:t.tripType==='oneway',legs:[leg(t)],...changes}
}
function calendar(...days){
 const plan={cells:days.map(([t])=>t)}
 const row={items:Object.fromEntries(days.map(([t,...quotes])=>[cellKey(t),{live:{quotes}}]))}
 return filters=>flightInventory(plan,row,filters)
}
const shown=(inventory,t=first)=>inventory.days.get(cellKey(t)).shown
const totals=inventory=>[...inventory.prices.values()].map(v=>v.total)

test('nonstop filtering changes the date winner and removes days without a qualifying fare',()=>{
 const stop={legs:[leg(first,{via:['AMS'],minutes:290})]}
 const calendarFor=calendar([first,price(first,90,stop),price(first,340)],
  [second,price(second,210)])
 const all=calendarFor({})
 assert.deepEqual(totals(all),[90,210])
 assert.equal(all.best.key,cellKey(first))
 const direct=calendarFor({stops:[0]})
 assert.deepEqual(totals(direct),[340,210])
 assert.equal(direct.best.key,cellKey(second))
 assert.equal(direct.priced,2)
 assert.equal(direct.best.offer,shown(direct,second)[0].offers[0])
 const stops=calendarFor({stops:[1]})
 assert.equal(stops.priced,1)
 assert.equal(stops.prices.has(cellKey(second)),false)
 assert.deepEqual(shown(stops,second),[])
 assert.equal(calendarFor({stops:[2]}).best,null)
 assert.deepEqual(totals(calendarFor({stops:[]})),[90,210])
})

test('the winning nearby flight carries its actual airport and cannot leak back into exact searches',()=>{
 const trip={...first,nearDestination:true}
 const nearby=price(trip,150,{legs:[leg(trip,{to:'LGW'})]})
 const row={items:{[cellKey(trip)]:{live:{quotes:[price(first,225),nearby]}}}}
 const search=(t,to=[])=>flightInventory({cells:[t]},row,{stops:[0],to})
 const all=search(trip)
 assert.equal(all.best.offer,nearby)
 assert.equal(shown(all)[0].trip.destination,'LGW')
 assert.equal(shown(all)[0].trip.nearDestination,undefined)
 assert.deepEqual(totals(search(trip,['LHR'])),[225])
 assert.deepEqual(totals(search(first)),[225])
 assert.equal(search(first,['LGW']).best,null)
})

test('seller, site and price constraints recalculate the lowest available group total',()=>{
 const b=price(first,260,{seller:'Agency B'})
 const g=price(first,220,{provider:'Google',seller:undefined})
 const search=calendar([first,price(first,195),b,g],[second,price(second,240,{seller:'Agency B'})])
 const selected=search({sellers:['Agency B']})
 assert.deepEqual(totals(selected),[260,240])
 assert.equal(selected.best.key,cellKey(second))
 assert.deepEqual(shown(selected)[0].offers,[b])
 assert.equal(shown(selected)[0].bySite.get('Wego'),b)
 assert.equal(shown(selected)[0].total,260)
 assert.equal(search({sites:['Google Flights']}).best.offer,g)
 assert.equal(search({sellers:['Agency B'],maxPrice:'239'}).best,null)
 assert.deepEqual(totals(search({multiple:true,maxPrice:'220'})),[195])
 assert.equal(search({multiple:true,maxPrice:'219'}).best,null)
})

test('checked and cabin baggage must be included by the same seller for the same price',()=>{
 const search=calendar([first,price(first,100),
  price(first,110,{seller:'A',baggage:{checked:'20 kg extra fee',cabin:'1 free carry-on'}}),
  price(first,120,{seller:'B',baggage:{checked:'1 free checked bag',cabin:'Not included'}}),
  price(first,155,{seller:'C',baggage:{checked:'23 kg',cabin:'7 kg'}})])
 assert.deepEqual(totals(search({cabin:true})),[110])
 assert.deepEqual(totals(search({checked:true})),[120])
 assert.deepEqual(totals(search({checked:true,cabin:true})),[155])
 assert.equal(search({checked:true,cabin:true,maxPrice:'130'}).best,null)
 assert.deepEqual(totals(search({})),[100])
})

test('every layover needs a published duration in range, while nonstop flights stay eligible',()=>{
 const connection=(total,via,waits)=>price(first,total,{legs:[leg(first,{via,minutes:470,
  layovers:waits?.map((minutes,i)=>({airport:via[i],minutes}))})]})
 const search=calendar([first,connection(80,['BRU']),connection(95,['FRA','BRU'],[55,180]),
  connection(110,['FRA','BRU'],[50]),connection(130,['AMS'],[60]),price(first,180)])
 assert.equal(search({stops:[1]}).best.offer.total,80)
 assert.equal(search({stops:[1],via:['BRU'],maxLayover:'180'}).best,null)
 assert.deepEqual(shown(search({minLayover:'60',maxLayover:'60'})).map(g=>g.total),[130,180])
 assert.equal(search({maxLayover:'120',stops:[2]}).best,null)
 assert.deepEqual(totals(search({minLayover:'55',maxLayover:'180',stops:[2]})),[95])
 assert.equal(search({via:['AMS'],minLayover:'61'}).best,null)
})

test('duration and stop limits apply per direction and reject missing flight durations',()=>{
 const t={...first,tripType:'return',end:'2036-04-18'}
 const back=changes=>leg(t,{from:t.destination,to:t.origin,date:t.end,...changes})
 const search=calendar([t,
  price(t,100,{legs:[leg(t),back({minutes:undefined,departure:t.end+'T05:00'})]}),
  price(t,160,{legs:[leg(t),back({minutes:240,via:['AMS']})]}),
  price(t,210,{legs:[leg(t),back({minutes:90})]})])
 assert.deepEqual(totals(search({duration:'90'})),[210])
 assert.equal(search({stops:[0],duration:'89'}).best,null)
 assert.deepEqual(totals(search({stops:[1],duration:'240'})),[160])
 assert.equal(search({stops:[1],duration:'239'}).best,null)
})

test('local departure windows can cross midnight and still respect the selected airline',()=>{
 const late=leg(first,{departure:first.start+'T23:45',arrival:second.start+'T00:15'})
 const search=calendar([first,price(first,100),price(first,145,{legs:[late]})])
 const night={departFrom:'22:00',departTo:'03:00',arriveTo:'00:30'}
 assert.deepEqual(totals(search(night)),[145])
 assert.equal(search({...night,airlines:['Other Air']}).best,null)
})

test('incomplete quotes never win and unscheduled references disappear under schedule filters',()=>{
 const search=calendar([first,price(first,40,{partial:true}),
  price(first,60,{sourceType:'web',url:'https://example.org/air',legs:undefined})])
 assert.equal(activeFilters({stops:[],checked:false,duration:''}),0)
 assert.equal(search({}).priced,0)
 assert.deepEqual(totals(search({})),[60])
 assert.equal(search({stops:[0]}).best,null)
 assert.deepEqual(totals(search({duration:'180'})),[])
})
