import test from 'node:test'
import assert from 'node:assert/strict'
import {cities, origins, search, itinerary} from './destinations.mjs'

const example = {
  origin:'CCU', start:'2027-01-08', end:'2027-01-15', today:'2026-12-15',
  flex:3, adults:2, budget:160000, interests:[],
}
const day = 86400000
const get = (id='BKK', settings={}) => search({...example, ...settings}).find(c=>c.id===id)

test('unique airport codes, geographic coordinates, and named local sights', () => {
  assert.ok(origins.length >= 80)
  assert.ok(cities.length >= 22)
  const ids = new Set(origins.map(c => c.id))
  assert.equal(ids.size,origins.length)
  assert.equal(new Set(cities.map(c=>c.id)).size,cities.length)
  for (const c of origins) {
    assert.match(c.id,/^[A-Z]{3}$/)
    assert.ok(c.name && c.country && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180)
  }
  for (const c of cities) {
    assert.ok(ids.has(c.id))
    assert.ok(c.good && c.bad && c.sights.length >= 6)
    assert.equal(new URL(c.visaUrl).protocol, 'https:')
    assert.ok(c.tags.every(t => ['Nature','Beaches','Nightlife','Food','Culture','City life'].includes(t)))
  }
})

test('date shifts preserve nights, stay in bounds and minimize whole-party price', () => {
  const results = search(example)
  assert.equal(results.length, cities.length)
  for (const c of results) {
    assert.equal(c.nights,7)
    assert.equal(c.alternatives.length,7)
    assert.deepEqual(c.alternatives.map(a => a.shift),[-3,-2,-1,0,1,2,3])
    for (const a of c.alternatives) {
      assert.equal(Date.parse(a.start)-Date.parse(example.start), a.shift*day)
      assert.equal(Date.parse(a.end)-Date.parse(example.end), a.shift*day)
      assert.ok(c.total <= a.total)
    }
    assert.deepEqual(Object.keys(c.costs).sort(),['flights','food','hotel','local','visa'])
    assert.ok(Object.values(c.costs).every(n => Number.isInteger(n) && n >= 0))
    assert.equal(c.total, Object.values(c.costs).reduce((x,y) => x+y,0))
    assert.equal(c.savings, c.baseTotal-c.total)
    assert.equal(c.baseTotal,c.alternatives[3].total)
    assert.equal(c.overBudget, c.total > example.budget)
    assert.ok(c.hours > 0 && c.km > 0)
    assert.equal(c.estimated,true)
  }
  assert.ok(results.some(c => c.savings > 0))
  assert.ok(results.every((c,i) => !i || c.score <= results[i-1].score))
  const locked = get('DAD',{flex:0})
  assert.equal(locked.start,example.start)
  assert.equal(locked.end,example.end)
  assert.equal(locked.savings,0)
  assert.equal(locked.total,get('DAD').baseTotal)
})

test('invalid ranges fail closed, past dates are dropped even with flexibility', () => {
  for (const invalid of [
    {origin:'???'},{start:'2027-02-29',end:'2027-03-07'},{end:example.start},{end:'2027-01-05'},
    {adults:0},{adults:1.5},{flex:-1},{flex:2.2},{budget:-5},{visaReserve:-100},{today:'2027-01-12'},
  ]) assert.deepEqual(search({...example,...invalid}),[])
  const remaining = get('HAN',{today:'2027-01-09'})
  assert.deepEqual(remaining.alternatives.map(a=>a.shift),[1,2,3])
  assert.equal(remaining.baseTotal,null)
  assert.equal(remaining.savings,0)
})

test('city of origin is excluded and affects estimates and visa reserves', () => {
  assert.ok(!get('DXB',{origin:'DXB'}))
  assert.equal(get('DXB',{origin:'AUH'}).costs.visa,0)
  assert.equal(get('DXB').costs.visa,8000)
  assert.equal(get('DXB',{visaReserve:7500}).costs.visa,15000)
  assert.notEqual(get('BKK').hours,get('BKK',{origin:'LHR'}).hours)
  assert.notEqual(get('BKK').total,get('BKK',{origin:'LHR'}).total)
  assert.ok(get('BKK').km > 1500 && get('BKK').km < 1750)
})

test('pairs share a room and additional adults get additional rooms', () => {
  const one = get('KUL',{adults:1})
  const two = get('KUL')
  const three = get('KUL',{adults:3})
  assert.equal(one.costs.hotel,two.costs.hotel)
  assert.ok(Math.abs(three.costs.hotel-2*one.costs.hotel) <= 50)
  assert.equal(three.costs.food,3*one.costs.food)
  assert.equal(three.costs.local,3*one.costs.local)
  assert.equal(three.rooms,2)
})

test('interest, date and budget changes influence the ranking', () => {
  assert.ok(search({...example,interests:['Beaches']})[0].tags.includes('Beaches'))
  assert.ok(search({...example,interests:['Nightlife','Food']})[0].tags.includes('Nightlife'))
  assert.ok(get('HKT',{budget:50000}).score < get('HKT').score)
  assert.ok(get('HKT',{start:'2027-09-08',end:'2027-09-15'}).score < get('HKT').score)
})

test('every draft covers arrival through departure and contains local places', () => {
  for (const result of search(example)) {
    const days = itinerary(result)
    assert.equal(days.length,8)
    assert.equal(days[0].date,result.start)
    assert.equal(days[7].date,result.end)
    assert.equal(new Set(days.map(d => d.date)).size,8)
    assert.ok(days.every(d => d.title && d.activities.length > 0))
    assert.ok(days.slice(1,-1).every(d=>d.places.length === 2))
  }
  const special = {start:'2028-02-28', end:'2028-03-02', flex:0}
  assert.deepEqual(itinerary(get('SIN',special)).map(d=>d.date),['2028-02-28','2028-02-29','2028-03-01','2028-03-02'])
  assert.equal(itinerary(get('MLE',{end:'2027-01-09'})).length,2)
  assert.equal(itinerary(get('BKK',{end:'2027-02-07'})).length,31)
  assert.deepEqual(itinerary({id:'???'}),[])
})
