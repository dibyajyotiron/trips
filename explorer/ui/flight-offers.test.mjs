import {test} from 'node:test'
import assert from 'node:assert/strict'
import {links} from './planner.mjs'
import {dayOffset,duration,flightLink,flightOffers} from './flight-offers.mjs'

const q={origin:'DXB',market:'AE',adults:2,currency:'AED'}
const d={id:'TFS',name:'Tenerife',country:'Spain',start:'2030-04-02',end:'2030-04-09'}
const offer={origin:q.origin,destination:d.id,start:d.start,end:d.end,adults:q.adults,currency:q.currency,
 sourceType:'supplier',kind:'flight',total:4600,provider:'Wego',legs:[
  {from:q.origin,to:d.id,departure:d.start+'T08:30',arrival:d.start+'T19:30',minutes:860,stops:1},
  {from:d.id,to:q.origin,departure:d.end+'T13:00',arrival:'2030-04-10T06:15',minutes:840,stops:1}
 ]}
test('flight lists keep supplier alternatives, research and unfinished quotes distinct',()=>{
 const outbound={...offer,partial:true,provider:'Google',legs:[offer.legs[0]],total:3600}
 const cheap={...offer,total:3850,legs:offer.legs.map(l=>({...l,minutes:1200,stops:2}))}
 const fast={...offer,total:4900,legs:offer.legs.map(l=>({...l,minutes:700,stops:2}))}
 const web={...offer,sourceType:'web',total:2600}
 const trip={...d,quotes:[outbound,cheap,fast,web,offer,
   {...outbound,currency:'USD'}, {...outbound,adults:1}, {...outbound,oneWay:true},
   {...outbound,legs:[{...offer.legs[0],from:'CCU'}]}, {...outbound,market:'IN'},
   {...outbound,legs:[{...offer.legs[0],departure:'2030-04-03T08:30'}]}]}
 assert.deepEqual(flightOffers(trip,q),{fares:[cheap,offer,fast],previews:[outbound],references:[web]})
 assert.deepEqual(flightOffers(trip,q,'minutes').fares,[fast,offer,cheap])
 assert.deepEqual(flightOffers(trip,q,'stops').fares,[offer,cheap,fast])
 assert.deepEqual(flightOffers({...trip,route:{returnAirport:'TFN'}},q),{fares:[],previews:[],references:[]})
})
test('timezone offsets use local calendar dates and missing durations never become zero',()=>{
 assert.equal(dayOffset(offer.legs[1]),'+1')
 assert.equal(dayOffset(offer.legs[0]),'')
 assert.equal(dayOffset({departure:'2030-04-10T00:01',arrival:'2030-04-09T23:55'}),'-1')
 assert.equal(dayOffset({}), '')
 assert.equal(duration(140),'2h 20m')
 assert.equal(duration(undefined),'')
})
test('saved broken Wego paths fall back to the current dated airport search',()=>{
 const current=links(d,q).filter(l=>l.kind==='flight')
 const old={...offer,url:'https://www.wego.co.in/flights/dxb/tfs/cheapest-flights-from-dubai-to-tenerife'}
 const fresh=new URL(flightLink(old,current))
 assert.equal(fresh.pathname,'/flights')
 assert.equal(fresh.searchParams.get('to'),'TFS')
 assert.equal(fresh.searchParams.get('fromDate'),d.start)
 assert.equal(flightLink({...offer,url:'https://www.wego.com/flights?result=ok'},current),'https://www.wego.com/flights?result=ok')
 assert.equal(flightLink({...offer,url:'javascript:void(0)'},current),fresh.href)
})
