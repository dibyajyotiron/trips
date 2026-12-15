import assert from 'node:assert/strict'
import test from 'node:test'
import { airports } from './ui/gateways.mjs'
import { countries } from './ui/countries.mjs'
import { originMarket, marketFor, validMarket, skyMarket, skyHost, skyHosts, wegoHost, wegoHosts } from './markets.mjs'

test('each offline airport resolves to a country and only US airports use US', () => {
  for (const { id, country } of airports) {
    assert.ok(validMarket(originMarket(id)), id)
    assert.equal(originMarket(id) === 'US', country === 'United States', id)
  }
  for (const [code, expected] of Object.entries({
    CCU:'IN', DEL:'IN', AUH:'AE', DXB:'AE', LHR:'GB', JFK:'US', KUL:'MY', HKG:'HK',
    RGN:'MM', ECN:'CY', SVD:'VC', XCH:'CX', CCK:'CC', SYD:'AU'
  })) assert.equal(originMarket(code.toLowerCase()), expected, code)
  assert.equal(originMarket('???'), 'US')
  assert.equal(originMarket(null), 'US')
})

test('only supported uppercase ISO codes override the departure market', () => {
  for (const {code} of countries) {
    assert.equal(marketFor({origin:'CCU',market:code}), code)
    assert.ok(skyHosts.includes(skyHost(code)))
    assert.ok(wegoHosts.includes(wegoHost(code)))
  }
  for (const market of [undefined, null, 'uk', 'UK', 'in', 'XY', 'IN ', 'constructor', ['IN'], 'IN@elsewhere.example']) {
    assert.equal(validMarket(market), false)
    assert.equal(marketFor({ origin:'DXB',market,passport:'IN',residence:'CA',currency:'EUR' }), 'AE')
  }
})

test('supplier domains are explicit, UK uses Skyscanner’s provider code, missing markets use a global form', () => {
  assert.equal(skyMarket('GB'), 'UK')
  assert.equal(skyMarket('US'), 'US')
  assert.equal(skyHost('MY'), 'www.skyscanner.com.my')
  assert.equal(wegoHost('AU'), 'au.wego.com')
  assert.equal(wegoHost('SA'), 'sa.wego.com')
  assert.equal(wegoHost('FI'), 'www.wego.com')
  assert.equal(skyHost('IS'), 'www.skyscanner.net')
  for (const host of [...skyHosts, ...wegoHosts]) assert.match(host, /^[a-z]+(?:\.[a-z]+)+$/)
})
