import test from 'node:test'
import assert from 'node:assert/strict'
import {parseFareRows,reviewedQuote} from './fare-import.mjs'
import {providerLinks} from '../provider-links.mjs'
import {validOffer} from './fare-search.mjs'

const one = {tripType:'oneway',origin:'CCU',destination:'DXB',start:'2038-01-20',adults:2,currency:'AED',market:'IN'}
const card = '12:40 PM – 9:15 PM IndiGo 10 hr 5 min CCU–DXB 1 stop 1 hr 40 min BOM 551 kg CO2e -9% emissions AED 2,047'
const row = 'Emirates EK 571 09:00 – 12:30 nonstop | Example Agency | AED 1,650.35'
const imported = (item,t=one,site='skyscanner',basis='group')=>reviewedQuote(item,t,site,basis,providerLinks(t))

test('separate pasted schedules and sellers from the provider, including vertical cards and local 12-hour times',()=>{
  const {rows,skipped} = parseFareRows([card,row,'Emirates','11:30 PM','CCU','5h 20m','Direct','02:50 +1','DXB','AED 1,430'].join('\n'),one)
  assert.equal(skipped,0)
  assert.equal(rows.length,3)
  const google = imported(rows[0],one,'google')
  assert.equal(google.provider,'Google')
  assert.equal(google.sourceType,'import')
  assert.equal(google.total,2047)
  assert.deepEqual(google.legs,[{from:'CCU',to:'DXB',departure:'2038-01-20T12:40',arrival:'2038-01-20T21:15',
    stops:1,airlines:['IndiGo'],flightNumbers:[]}])
  const sky = imported(rows[1])
  assert(validOffer(sky,one))
  assert.equal(sky.provider,'Skyscanner')
  assert.equal(sky.seller,'Example Agency')
  assert.equal(sky.total,1650.35)
  assert.equal(sky.linkType,'search')
  assert.equal(sky.url,providerLinks(one).find(l=>l.id==='skyscanner').url)
  assert.deepEqual(sky.legs[0].flightNumbers,['EK 571'])
  assert.equal(sky.legs[0].stops,0)
  const wego = imported(rows[2],one,'wego')
  assert.equal(wego.provider,'Wego')
  assert.equal(wego.legs[0].arrival,'2038-01-21T02:50')
  assert.equal(wego.legs[0].departure,'2038-01-20T23:30')
})

test('only explicit price units can produce reviewed totals and calculated party prices remain estimates',()=>{
  const t = {...one,adults:3}
  const {rows} = parseFareRows([row,row+' per adult',row+' total'].join('\n'),t)
  assert.equal(imported(rows[0],t,'wego',''),undefined)
  assert.equal(imported(rows[1],t),undefined)
  assert.equal(imported(rows[2],t,'wego','adult'),undefined)
  const quote = imported(rows[1],t,'wego','adult')
  assert.equal(quote.total,4951.05)
  assert.equal(quote.estimated,true)
  assert.equal(quote.perAdult,1650.35)
  assert.equal(imported(rows[2],t).total,1650.35)
})

test('returns and open-jaw trips require two full schedules, including the correct second date',()=>{
  const back = {...one,tripType:'return',end:'2038-01-28'}
  const multi = {...back,tripType:'multi',secondOrigin:'AUH',secondDestination:'CDG'}
  const full = row.replace('| Example','| New Air 16:30–01:30+1 1 stop | Example')
  for (const trip of [back,multi]){
    const {rows,skipped} = parseFareRows(row+'\n'+full,trip)
    assert.equal(skipped,1)
    assert.equal(rows.length,1)
    const v = imported(rows[0],trip)
    assert(validOffer(v,trip))
    assert.equal(v.legs[1].from,trip.secondOrigin||'DXB')
    assert.equal(v.legs[1].to,trip.secondDestination||'CCU')
    assert.equal(v.legs[1].departure,'2038-01-28T16:30')
    assert.equal(v.legs[1].arrival,'2038-01-29T01:30')
    assert.equal(v.legs[1].stops,1)
    assert.equal(v.total,1650.35)
  }
})

test('skip stale or ambiguous pasted text, mixed amounts, unsupported units, routes and markup',()=>{
  for (const bad of [row+' AED 2,000',row+' <script>',row+' https://test.com',row+' 1 adult',
    card.replace('DXB','AUH'),card+' 2038-01-21',card.replace('12:40','25:40'),card+' round trip',
    'Sample Air 09:00 CCU 5h Nonstop 12:30 SHJ AED 1350',
    ...['1.2k','USD 800','₹1,444','AED 34 500','AED 1,20.50','AED 0','AED -1','from AED 500'].map(p=>row.replace('AED 1,650.35',p))]){
    assert.equal(parseFareRows(bad,one).rows.length,0,bad)
  }
  const t={...one,currency:'INR'}
  assert.equal(imported(parseFareRows(row.replace('AED 1,650.35','₹1,45,000'),t).rows[0],t).total,145000)
})

test('manual entries emit only reviewed fare fields, reject invalid times, numbers, sellers or sites',()=>{
  const entry = {legs:[{airline:'Sky Air',numbers:'XY 45, XY 46',out:'12:20',arr:'20:20',offset:'0',stops:'1'}],
    seller:'Sky Air',amount:'2000.00',url:'https://example.com'}
  const trip = {...one,passport:'Private',notes:'Private'}
  const quote = imported(entry,trip)
  assert.doesNotMatch(JSON.stringify(quote),/Private|example\.com/)
  assert.deepEqual(quote.legs[0].flightNumbers,['XY 45','XY 46'])
  for(const patch of [{out:'25:00'},{offset:'9'},{stops:'22'},{numbers:'ABC'},{airline:''}]){
    assert.equal(imported({...entry,legs:[{...entry.legs[0],...patch}]}),undefined)
  }
  assert.equal(imported({...entry,seller:'https://bad.test'}),undefined)
  assert.equal(imported({...entry,amount:'1e9'}),undefined)
  assert.equal(imported(entry,one,'unverified'),undefined)
})
