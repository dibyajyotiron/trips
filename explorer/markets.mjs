import { airports } from './ui/gateways.mjs'
import { countries, resolveCountry } from './ui/countries.mjs'

// The gateway list includes regional labels and shared territories that
// don't always match ICU's short country names. Use the airport in those cases.
const exceptions = new Map(Object.entries({
  HKG: 'HK', ECN: 'CY', RGN: 'MM', HLE: 'SH', HGA: 'SO', UVF: 'LC', SBH: 'BL', SFG: 'MF',
  SKB: 'KN', NEV: 'KN', FSP: 'PM', SVD: 'VC', XCH: 'CX', CCK: 'CC', HIR: 'SB'
}))
const byAirport = new Map(airports.map(({ id, country }) =>
  [id, exceptions.get(id) || resolveCountry(country)?.code]))
const codes = new Set(countries.map(c => c.code))
export const validMarket = code => codes.has(code)
export const originMarket = origin =>
  (typeof origin === 'string' && byAirport.get(origin.trim().toUpperCase())) || 'US'
export const marketFor = ({origin, market}) => validMarket(market) ? market : originMarket(origin)

// Closed lists of supplier-published sites. Never derive a host from user input.
// https://developers.skyscanner.net/docs/getting-started/localisation
const sky = new Map(Object.entries({
  AE:'ae', AR:'com.ar', AT:'at', AU:'com.au', BR:'com.br', CA:'ca', CH:'ch', CO:'com.co',
  CZ:'cz', DE:'de', DK:'dk', EG:'com.eg', ES:'es', FI:'fi', FR:'fr', GB:'net', GG:'gg',
  HK:'com.hk', HR:'com.hr', HU:'hu', ID:'co.id', IE:'ie', IL:'co.il', IN:'co.in', IT:'it',
  JP:'jp', KR:'co.kr', MX:'com.mx', MY:'com.my', NL:'nl', NO:'no', NZ:'co.nz', PH:'com.ph',
  PK:'pk', PL:'pl', PT:'pt', QA:'qa', RO:'ro', RU:'ru', SA:'com.sa', SE:'se', SG:'com.sg',
  SK:'com.sk', TH:'co.th', TR:'com.tr', TW:'com.tw', UA:'com.ua', US:'com', VN:'com.vn', ZA:'co.za'
}).map(([code, suffix]) => [code, 'www.skyscanner.' + suffix]))
sky.set('GR', 'gr.skyscanner.com')

// Regional flight sites published by Wego on https://www.wego.com/flights.
// For example, the UK uses wegotravel.co.uk and Australia uses au.wego.com.
const wego = new Map(Object.entries({
  AE:'wego.ae', BD:'wego.com.bd', BR:'wegoviajar.com.br', CA:'wegotravel.ca',
  CH:'wegotravel.ch', CL:'wego.cl', CN:'wego.cn', CO:'wego.com.co', DE:'wegoreise.de',
  ES:'wego.com.es', FR:'wego.fr', GB:'wegotravel.co.uk', HK:'wego.hk', ID:'wego.co.id',
  IE:'wego.ie', IN:'wego.co.in', IT:'wegoviaggio.it', JP:'wegotravel.jp', KR:'wego.co.kr',
  LK:'wego.lk', LY:'wego.ly', MA:'wegotravel.ma', MX:'wego.mx', MY:'wego.com.my',
  NG:'wego.com.ng', NL:'wegoreizen.nl', NZ:'wegotravel.co.nz', PH:'wego.com.ph',
  PK:'wego.pk', PL:'wegoprodroz.pl', PS:'wego.ps', PT:'wego.com.pt', QA:'wego.qa',
  SD:'wego.sd', SE:'wegoresa.se', SG:'wego.com.sg', TR:'wego.com.tr', TW:'wego.tw',
  US:'wego.com', VN:'wego.vn', ZA:'wego.co.za'
}).map(([code, host]) => [code, 'www.' + host]))
for (const code of 'AO AR AU BH BW CD CI CM DZ EG ET GA GH IQ JO KE KW LB ML MO MU MZ NA OM RW SA SN TH TN TZ UG ZM ZW'.split(' ')) {
  wego.set(code, code.toLowerCase() + '.wego.com')
}

export const skyMarket = code => code === 'GB' ? 'UK' : code
export const skyHost = code => sky.get(code) || 'www.skyscanner.net'
export const wegoHost = code => wego.get(code) || 'www.wego.com'
export const skyHosts = Object.freeze([...sky.values()])
export const wegoHosts = Object.freeze([...wego.values()])
