import assert from 'node:assert/strict'
import test from 'node:test'
import {groupFlights,selectFlights} from './provider-board.mjs'

const leg={from:'CCU',to:'DXB',departure:'2038-01-20T08:50',arrival:'2038-01-20T12:25',
  flightNumbers:['EK 571'],airlines:['Emirates'],stops:0,minutes:305}
const back={from:'DXB',to:'CCU',departure:'2038-01-25T19:20',arrival:'2038-01-26T01:30',
  flightNumbers:['EK 570'],airlines:['Emirates'],stops:0,minutes:280}
const quote=(provider,total,details={})=>({provider,total,seller:'Agency A',sourceType:'supplier',legs:[leg],...details})

test('each provider displays its own cheapest seller for a matching flight and retains every offer',()=>{
  const offers=[
    quote('Wego',910,{estimated:true,sourceType:'public'}),
    quote('Wego',880,{seller:'Agency B',legs:[{...leg,flightNumbers:['EK571']}]}),
    quote('Google',890,{legs:[{...leg,flightNumbers:[]}],sourceType:'public'}),
    quote('Skyscanner',930,{legs:[{...leg,flightNumbers:['ek-571']}],sourceType:'import'}),
    quote('Other airline',905)
  ]
  const groups=groupFlights(offers)
  assert.equal(groups.length,1)
  const [row]=groups
  assert.equal(row.total,880)
  assert.equal(row.bySite.get('Wego').seller,'Agency B')
  assert.equal(row.bySite.get('Skyscanner').sourceType,'import')
  assert.equal(row.bySite.get('Google Flights').total,890)
  assert.equal(row.bySite.get('Other airline').total,905)
  assert.deepEqual(row.offers.map(q=>q.total),[880,890,905,910,930])
  assert.ok(row.offers[3].estimated)
  assert.equal(offers[0].total,910)
})

test('same carrier cannot collapse conflicting flight numbers or local times into one row',()=>{
  const quotes=[quote('Wego',920),...[{flightNumbers:[]},{flightNumbers:['EK570']},{arrival:'2038-01-21T12:25'},
    {departure:'2038-01-20T09:00'},{from:'DEL'},{to:'DWC'},{arrival:null}]
    .map(fields=>quote('Google',860,{legs:[{...leg,...fields}]}))]
  for (const list of [quotes,[...quotes].reverse()]) assert.equal(groupFlights(list).length,quotes.length)
  assert.equal(groupFlights([quote('Wego',920),quote('Google',900,{legs:[{...leg,flightNumbers:[],airlines:['IndiGo']}]})]).length,2)
})

test('connections without flight numbers need every stopover, and conflicting via airports stay separate',()=>{
  const via={...leg,stops:1,via:['BOM'],flightNumbers:['6E 123','6E 20'],airlines:['IndiGo']}
  const quotes=[via,{...via,flightNumbers:['6E123','6E20']},{...via,via:['DEL']},{...via,via:[],flightNumbers:[]},
    {...via,via:[],flightNumbers:[]},{...via,flightNumbers:['6E 123','6E 21']}].map((v,i)=>quote('Wego',800+i,{legs:[v]}))
  const groups=selectFlights(groupFlights(quotes))
  assert.deepEqual(groups.map(group=>group.offers.length),[2,1,1,1,1])
  assert.deepEqual(groups[0].legs[0].via,['BOM'])
})

test('both legs identify return and multi-city itineraries, including overnight arrivals',()=>{
  const quotes=[back,{...back,flightNumbers:['EK570']},{...back,arrival:'2038-01-25T23:50'},{...back,from:'AUH'}]
    .map((v,i)=>quote('Wego',1100+i,{legs:[leg,v]}))
  const groups=selectFlights(groupFlights(quotes))
  assert.equal(groups.length,3)
  assert.equal(groups[0].offers.length,2)
  assert.equal(groups[0].minutes,585)
})

test('sorting and filtering work across all offers and put missing schedules last for time-based sorts',()=>{
  const early={...leg,airlines:['IndiGo'],departure:'2038-01-20T04:20',minutes:520,stops:1}
  const groups=groupFlights([quote('A',920),quote('B',620,{legs:[early]}),quote('C',770,{legs:[]})])
  const providers=options=>selectFlights(groups,options).map(g=>g.offers[0].provider)
  assert.deepEqual(providers(),['B','C','A'])
  assert.deepEqual(providers({order:'departure'}),['B','A','C'])
  assert.deepEqual(providers({order:'minutes'}),['A','B','C'])
  assert.deepEqual(providers({stops:'direct'}),['A'])
  assert.deepEqual(providers({stops:'connection'}),['B'])
  assert.deepEqual(providers({airline:'IndiGo'}),['B'])
  assert.deepEqual(providers({airline:'IndiGo',stops:'direct'}),[])
})

test('public connecting fare without flight numbers matches only an unambiguous via and airline',()=>{
  const route={...leg,stops:1,via:['HYD'],flightNumbers:['6E 123','6E 413'],airlines:['IndiGo']}
  const google=quote('Google',980,{legs:[route]})
  const wego=quote('Wego',830,{legs:[{...route,flightNumbers:[]}],sourceType:'public',scheduleId:'a'})
  const second=quote('Wego',850,{...wego,seller:'Agency B'})
  const groups=groupFlights([google,wego,second])
  assert.equal(groups.length,1)
  assert.ok(groups[0].matchedByTime)
  assert.equal(groups[0].offers.length,3)
  assert.deepEqual(groups[0].legs[0].flightNumbers,route.flightNumbers)
  // A second Wego itinerary has identical displayed times, but a different ID.
  // Neither may inherit the price or flight numbers from Google's listing.
  for (const rows of [[google,wego,{...wego,scheduleId:'b'}],[{...wego,scheduleId:'b'},wego,google]]) {
    const split=groupFlights(rows)
    assert.equal(split.length,3)
    assert.ok(split.every(g=>!g.matchedByTime))
  }
  assert.equal(groupFlights([google,{...wego,legs:[{...route,flightNumbers:[],via:['BOM']}]}]).length,2)
})

test('filtering by seller recalculates prices and rank from that seller alone',()=>{
  const rows=groupFlights([
    quote('Wego',800),quote('Wego',940,{seller:'Agency B'}),quote('Google',890),
    quote('Wego',920,{seller:'Agency B',legs:[{...leg,departure:'2038-01-20T15:20'}]})
  ])
  const filtered=selectFlights(rows,{seller:'Agency B'})
  assert.deepEqual(filtered.map(r=>r.total),[920,940])
  assert.equal(filtered[1].bySite.get('Wego').total,940)
  assert.equal(filtered[1].bySite.has('Google Flights'),false)
  assert.equal(selectFlights(rows)[0].total,800)
})

test('unknown schedules remain separate with stable unique keys',()=>{
  const rows=groupFlights([quote('Wego',910,{legs:[{...leg,arrival:null}]}),quote('Google',1000,{legs:[{...leg,arrival:null}]})])
  assert.equal(rows.length,2)
  assert.notEqual(rows[0].key,rows[1].key)
})
