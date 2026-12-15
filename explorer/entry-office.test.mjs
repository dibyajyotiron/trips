import test from 'node:test'
import assert from 'node:assert/strict'
import { entryOffice } from './entry-office.mjs'
import { countries } from './ui/countries.mjs'

test('entry help resolves official visitor portals for likely destinations and country aliases', () => {
  for (const [name, host] of [
    ['Sri Lanka', 'www.immigration.gov.lk'], ['Viet Nam', 'evisa.gov.vn'], ['भारत', 'www.indianvisaonline.gov.in'],
    ['THA', 'www.thaievisa.go.th'], ['Malaysia', 'www.imi.gov.my'], ['SG', 'www.ica.gov.sg'],
    ['Indonesia', 'evisa.imigrasi.go.id'], ['Maldives', 'www.immigration.gov.mv'],
    ['UAE', 'u.ae'], ['Georgia', 'www.geoconsul.gov.ge'], ['Türkiye', 'www.mfa.gov.tr'],
    ['Hong Kong SAR', 'www.immd.gov.hk'], ['domINICan Rep.', 'servicios360.mirex.gob.do'],
    ['Greece', 'home-affairs.ec.europa.eu'], ['Romania', 'home-affairs.ec.europa.eu'],
    ['U.K.', 'www.gov.uk'], ['Ireland', 'www.irishimmigration.ie'], ['Cyprus', 'www.gov.cy']
  ]) assert.equal(new URL(entryOffice(name).url).hostname, host, name)
})

test('only fixed HTTPS office links are returned, with no assumptions about entry or fees', () => {
  const covered = countries.filter(c => entryOffice(c.code))
  assert.ok(covered.length >= 100)
  for (const c of covered) {
    const office = entryOffice(c.code)
    assert.equal(entryOffice(c.name), office)
    assert.equal(entryOffice(c.alpha3), office)
    assert.equal(Object.isFrozen(office), true)
    assert.deepEqual(Object.keys(office).sort(), ['title', 'url'])
    assert.ok(office.title.trim())
    const url = new URL(office.url)
    assert.equal(url.protocol, 'https:')
    assert.equal(url.username + url.password + url.port + url.hash, '')
    assert.ok([...url.searchParams.keys()].every(k => ['lang','id','page_id'].includes(k)))
  }
})

test('unknown names, cities and nearby territories never inherit another country’s entry advice', () => {
  for (const country of [undefined, null, 99, [], {}, 'Atlantis', 'Dubai', 'Bali', 'Northern Cyprus',
    'France / UK', 'Sri Lanka?passport=IN', 'https://www.gov.uk/', 'India\n<extra>', '__proto__']) {
    assert.equal(entryOffice(country), null)
  }
})
