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

test('nonstop carrier codes match different display names for EY and 3L only when unambiguous',()=>{
  for (const [carrierCode,full,short,number] of [
    ['EY','Etihad Airways','Etihad','EY 123'],
    ['3L','Air Arabia Abu Dhabi','Air Arabia','3L 167']
  ]) {
    const route={...leg,to:'AUH',carrierCode,airlines:[full],flightNumbers:[]}
    const wego=quote('Wego',750,{legs:[route],scheduleId:'a'})
    const google=quote('Google',800,{legs:[{...route,airlines:[short],flightNumbers:[number]}]})
    for (const offers of [[wego,google],[google,wego]]) {
      const rows=groupFlights(offers)
      assert.equal(rows.length,1)
      assert.ok(rows[0].matchedByTime)
      assert.equal(rows[0].bySite.size,2)
      assert.deepEqual(rows[0].legs[0].flightNumbers,[number])
      assert.equal(groupFlights([...offers,{...wego,scheduleId:'b'}]).length,3)
      assert.equal(groupFlights([...offers,quote('Google',880,{legs:[{...google.legs[0],flightNumbers:[carrierCode+' 456']}]})]).length,3)
    }
  }
})

test('conflicting codes override matching names and a connecting carrier alone cannot identify the route',()=>{
  const route={...leg,flightNumbers:[],carrierCode:'EY',airlines:['Etihad Airways']}
  const groups=(a,b)=>groupFlights([quote('Wego',800,{legs:[a]}),quote('Google',810,{legs:[b]})]).length
  const alias={...route,airlines:['Etihad']}
  assert.equal(groups(route,{...route,carrierCode:'3L'}),2)
  assert.equal(groups(route,{...alias,carrierCode:undefined,flightNumbers:['EY 123']}),2)
  assert.equal(groups({...route,carrierCode:'ETD'},{...alias,carrierCode:'ETD'}),2)
  const connection={...route,stops:1,via:['DEL']}
  assert.equal(groups(connection,{...connection,airlines:['Etihad']}),2)
  assert.equal(groups(connection,{...connection,carrierCode:'3L'}),2)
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

test('seller filters keep matching segment schedules and never borrow another fare’s bag allowance',()=>{
  const sparse={...leg,arrival:'2038-01-20T17:15',minutes:595,airlines:['IndiGo'],flightNumbers:[],stops:1,via:['BOM']}
  const full={...sparse,carrierCode:'6E',flightNumbers:['6E 211','6E 312'],aircraft:['Airbus A320'],
    layovers:[{airport:'BOM',minutes:180}],segments:[
      {from:'CCU',to:'BOM',departure:sparse.departure,arrival:'2038-01-20T11:40',arrivalTerminal:'2'},
      {from:'BOM',to:'DXB',departure:'2038-01-20T14:40',arrival:sparse.arrival,aircraft:'Airbus A320'}]}
  const offer=quote('Wego',820,{legs:[sparse]})
  const detailed=quote('Google',930,{legs:[full],seller:'Agency B',baggage:{checked:'20 kg'}})
  const rows=groupFlights([offer,detailed])
  assert.equal(rows.length,1)
  const [filtered]=selectFlights(rows,{seller:'Agency A'})
  assert.deepEqual(filtered.legs,[full])
  assert.ok(filtered.matchedByTime)
  assert.equal(filtered.offers.length,1)
  assert.equal(filtered.offers[0].baggage,undefined)
  assert.equal(filtered.bySite.size,1)
  assert.equal(offer.legs[0].aircraft,undefined)
  assert.equal(detailed.baggage.checked,'20 kg')
  for(const patch of [{from:'DEL'},{to:'AUH'},{via:['DEL']},{layovers:[{airport:'BOM',minutes:240}]},
    {segments:[{...full.segments[0],arrival:'2038-01-20T10:40'},full.segments[1]]}]){
    const distinct=quote('Skyscanner',760,{legs:[{...full,...patch}]})
    assert.equal(groupFlights([distinct,detailed]).length,2)
  }
})
