import assert from 'node:assert/strict'
import {test} from 'node:test'
import {defaults,shift} from './planner.mjs'
import {combineTrip,researchBody,review} from './journey.mjs'

const q={...defaults(),start:'2090-02-01',end:'2090-03-01'}
const route={returnAirport:'SGN',bases:[
 {name:'Hanoi',nights:14,start:q.start,end:shift(q.start,14),sources:[{url:'https://guide.example.org/hanoi'}]},
 {name:'Ho Chi Minh City',nights:14,start:shift(q.start,14),end:q.end,activities:['Do not resend this text']}
]}
const d={id:'HAN',name:'Hanoi',country:'Vietnam',lat:21,lng:105,start:q.start,end:q.end,route}

test('regional research retains base nights and airports without sending previous prose, citations or coordinate details',()=>{
 for(const action of ['itinerary','prices']){
  const request=researchBody(q,action,d)
  assert.deepEqual(request.destination.route,{returnAirport:'SGN',bases:[{name:'Hanoi',nights:14},{name:'Ho Chi Minh City',nights:14}]})
  assert.equal(request.flex,0)
  assert.doesNotMatch(JSON.stringify(request),/guide\.example|Do not resend/)
 }
 assert.equal(researchBody(q,'entry',d).destination.route,undefined)
 assert.match(review(q).join(' '),/intercity/)
})

test('a short refresh and delayed full-stay provider response cannot replace an open-jaw day plan or misprice it',()=>{
 const days=[{title:'Detailed market walk'}]
 const plan=combineTrip({...d,costs:{intercity:{total:120}}},{days},'itinerary')
 const quotes=[{kind:'flight',total:420},{kind:'hotel',total:520}]
 const price=combineTrip(plan,{days:[{title:'Generic'}],quotes,costs:{food:{total:50}}},'prices')
 const supplier=combineTrip(price,{quotes},'supplier')
 assert.equal(supplier.route,route)
 assert.equal(supplier.days,days)
 assert.deepEqual(supplier.quotes,[])
 assert.deepEqual(supplier.costs,{intercity:{total:120},food:{total:50}})
 const loop=combineTrip({...d,route:{...route,returnAirport:'HAN'}},{quotes},'supplier')
 assert.deepEqual(loop.quotes,[quotes[0]])
})

test('explicit expansion excludes the entire larger shortlist while standard search keeps only recent history',()=>{
 const recent=Array.from({length:45},()=>({id:'HAN',country:'Vietnam',extra:'private'}))
 const request=alternatives=>researchBody(q,'discover',null,'',false,{recent,alternatives})
 assert.equal(request(false).recentDestinations.length,24)
 assert.equal(request(true).recentDestinations.length,45)
 assert.doesNotMatch(JSON.stringify(request(true)),/private/)
})

test('a long search respects the selected move frequency and removes the choice for a short stay',()=>{
 assert.equal(researchBody(q,'discover').routeStyle,'weekly')
 assert.equal(researchBody({...q,routeStyle:'one'},'country',null,'Spain').routeStyle,'one')
 assert.match(review({...q,routeStyle:'one'}).join(' '),/Stay in one place/)
 assert.equal(researchBody({...q,routeStyle:'slow',end:shift(q.start,5)},'discover').routeStyle,undefined)
})
