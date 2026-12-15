import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { origins } from './destinations.mjs'
import { airports, gateways } from './ui/gateways.mjs'

const byId = new Map(airports.map(item => [item.id, item]))
const localAtlas = new URL('./ui/node_modules/world-atlas/countries-50m.json', import.meta.url)
const omitted = [
  'Antarctica', 'Ashmore and Cartier Is.', 'Br. Indian Ocean Ter.', 'Fr. S. Antarctic Lands',
  'Heard I. and McDonald Is.', 'Palestine', 'Pitcairn Is.', 'S. Geo. and the Is.', 'Siachen Glacier',
]

test('gateways use the map’s exact country names and only skip known exceptions', {
  skip: existsSync(localAtlas) ? false : 'Rebuild the UI dependencies to check the atlas',
}, () => {
  const data = JSON.parse(readFileSync(localAtlas, 'utf8'))
  const keys = data.objects.countries.geometries.map(f => f.properties.name)
  assert.deepEqual(Object.keys(gateways).sort(), keys.filter(key => !omitted.includes(key)).sort())
})

test('departure list includes every original airport once and every gateway', () => {
  assert.equal(airports.length, byId.size)
  assert.ok(airports.length >= 450)
  for (const entry of origins) assert.deepEqual(byId.get(entry.id), entry)
  const used = new Set()
  for (const [country, airportsForCountry] of Object.entries(gateways)) {
    assert.ok(Array.isArray(airportsForCountry) && airportsForCountry.length, country)
    assert.equal(airportsForCountry.length, new Set(airportsForCountry.map(a => a.id)).size, country)
    for (const {via, ...airport} of airportsForCountry) {
      assert.match(airport.id, /^[A-Z]{3}$/)
      assert.ok(airport.name.trim() && airport.country.trim())
      assert.ok(Number.isFinite(airport.lat) && Math.abs(airport.lat) <= 90, airport.id)
      assert.ok(Number.isFinite(airport.lng) && Math.abs(airport.lng) <= 180, airport.id)
      assert.deepEqual(airport, byId.get(airport.id))
      if (!via) {
        assert.ok(!used.has(airport.id), airport.id)
        used.add(airport.id)
      }
    }
  }
  assert.equal(used.size, airports.length)
})

test('preserves atlas aliases, preferred gateways, islands and current airport codes', () => {
  for (const [country, id] of Object.entries({
    'United States of America':'JFK', 'United Arab Emirates':'DXB', 'United Kingdom':'LHR',
    'Bosnia and Herz.':'SJJ', 'Macedonia':'SKP', 'Turkey':'IST', 'Hong Kong':'HKG',
    'Faeroe Is.':'FAE', 'Åland':'MHQ', 'Moldova':'RMO', 'Kyrgyzstan':'BSZ',
    'Cambodia':'KTI', 'Angola':'NBJ', 'Mongolia':'UBN',
  })) assert.equal(gateways[country][0].id, id, country)
  assert.equal(gateways.Macedonia[0].country, 'North Macedonia')
  for (const id of ['ATH','JMK','JTR']) assert.ok(gateways.Greece.some(a => a.id === id))
  for (const id of ['CCU','BLR','DEL','BOM','IXB']) assert.ok(gateways.India.some(a => a.id === id))
  for (const key of omitted) assert.equal(gateways[key], undefined)
})

test('cross-border gateways keep the true airport city, country and an explicit via flag', () => {
  for (const [key, code, country] of [
    ['Andorra','BCN','Spain'], ['Liechtenstein','ZRH','Switzerland'], ['Monaco','NCE','France'],
    ['San Marino','RMI','Italy'], ['Vatican','FCO','Italy'], ['Ukraine','RZE','Poland'],
  ]) {
    assert.equal(gateways[key][0].id, code)
    assert.equal(gateways[key][0].country, country)
    assert.ok(gateways[key].every(a => a.via && a.country !== key))
    assert.equal(byId.get(code).via, undefined)
  }
})

