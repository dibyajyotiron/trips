import assert from 'node:assert/strict'
import test from 'node:test'
import {costs,detail,eligibleFlightQuote,keyFor,links,marketPatch,restoreProfile,tripText} from './planner.mjs'
import {storage} from './storage.mjs'

const q={origin:'DXB',originName:'Dubai',market:'AE',currency:'AED',adults:2}
const d={id:'HAN',name:'Hanoi',country:'Vietnam',start:'2027-02-01',end:'2027-03-01'}
const roundTrip={kind:'flight',origin:'DXB',destination:'HAN',start:d.start,end:d.end,currency:'AED',adults:2,
 total:2950,sourceType:'supplier',legs:[{from:'DXB',to:'HAN',departure:d.start+'T08:00:00'},{from:'HAN',to:'DXB',departure:d.end+'T22:00:00'}]}
const multi={...d,route:{returnAirport:'SGN',bases:[
 {name:'Hanoi',start:d.start,end:'2027-02-08',nights:7},
 {name:'Da Nang',start:'2027-02-08',end:'2027-02-18',nights:10},
 {name:'Ho Chi Minh City',start:'2027-02-18',end:d.end,nights:11}
]}}

test('departure follows the airport unless a market was explicitly pinned, keeping saved fares separate',()=>{
 const airport={...q,market:undefined}
 assert.deepEqual(marketPatch('CCU'),{market:'IN',marketOverride:''})
 assert.deepEqual(marketPatch('DXB','invalid'),{market:'AE',marketOverride:''})
 const pinned=marketPatch('DXB','AE')
 assert.deepEqual(marketPatch('CCU',pinned.marketOverride),{market:'AE',marketOverride:'AE'})
 assert.equal(detail(d,airport).market,'AE')
 assert.equal(keyFor(d,airport),keyFor(d,q))
 const bookmark={...q,market:'IN'}
 assert.notEqual(keyFor(d,bookmark),keyFor(d,airport))
 assert.equal(detail(d,bookmark).market,'IN')
 assert.ok(eligibleFlightQuote({...roundTrip,market:'IN'},d,bookmark))
 assert.ok(!eligibleFlightQuote({...roundTrip,market:'IN'},d,airport))
})

test('a legacy fixed default no longer pins a profile to India, while explicit overrides survive restoration',()=>{
 const activeId='f67145f6-3da4-4b78-9387-cedbf4f56d35'
 const prefs=value=>storage.setItem('trips.v3.prefs.'+activeId,JSON.stringify(value))
 prefs({...q,market:'IN',passport:'Canada',residence:'Spain'})
 const restored=restoreProfile({activeId})
 assert.equal(restored.market,'AE')
 assert.equal(restored.marketOverride,'')
 prefs({...restored,...marketPatch('DXB','IN')})
 const manual=restoreProfile({activeId})
 assert.equal(manual.marketOverride,'IN')
 assert.equal(manual.market,'IN')
})
test('use a matching supplier group return over a cheaper web reference or incomplete rate',()=>{
 const web={...roundTrip,sourceType:'web',total:1400}
 const wrong=[{legs:undefined},{partial:true},{subtotal:true},{oneWay:true},{adults:1},{currency:'USD'},{expiresAt:'2005-01-01'},{market:'IN'},
  {legs:[roundTrip.legs[0]]},{legs:[roundTrip.legs[0],{...roundTrip.legs[1],to:'AUH'}]},
  {legs:[roundTrip.legs[0],{...roundTrip.legs[1],departure:'2027-02-27'}]}]
  .map(change=>({...roundTrip,total:50,...change}))
 assert.ok(wrong.every(v=>!eligibleFlightQuote(v,d,q)))
 assert.equal(costs({...d,quotes:[...wrong,web,roundTrip]},q).total,2950)
 assert.equal(costs({...d,quotes:[web]},q).rows[0].estimate,true)
 assert.equal(costs({...d,quotes:[roundTrip],entered:{flight:'1550'},perUnit:{flight:true}},q).total,3100)
})
test('multi-city stays reject a single hotel for a month and a flight back from the wrong airport',()=>{
 const hotel={...roundTrip,kind:'hotel',rooms:1,nights:28}
 const item={...multi,quotes:[roundTrip,hotel],costs:{intercity:{total:330,estimated:true}}}
 const c=costs(item,q)
 assert.equal(c.rows.length,7)
 assert.equal(c.total,330)
 assert.equal(c.count,1)
 assert.equal(detail(item,q).returnAirport,'SGN')
 assert.match(tripText(item,q),/Da Nang.*10 nights/)
 const options=links(item,q).filter(r=>r.kind==='hotel')
 assert.deepEqual([...new Set(options.map(v=>v.city))],multi.route.bases.map(b=>b.name))
 assert.ok(options.every(v=>multi.route.bases.some(b=>v.city===b.name&&v.start===b.start&&v.end===b.end)))
})
