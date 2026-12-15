import world from 'world-atlas/countries-50m.json' with { type: 'json' }
import { resolveCountry } from './countries.mjs'

// An atlas key can differ from an ICU region name and from ChatGPT's spelling.
// Keep the exact Natural Earth key for drawing, including the abbreviated ones.
const codes = new Map(Object.entries({
  'Vatican':'VA', 'Marshall Is.':'MH', 'N. Mariana Is.':'MP', 'U.S. Virgin Is.':'VI',
  'S. Geo. and the Is.':'GS', 'Br. Indian Ocean Ter.':'IO', 'Saint Helena':'SH',
  'Pitcairn Is.':'PN', 'Falkland Is.':'FK', 'Cayman Is.':'KY', 'British Virgin Is.':'VG',
  'Turks and Caicos Is.':'TC', 'S. Sudan':'SS', 'Solomon Is.':'SB',
  'St. Vin. and Gren.':'VC', 'Saint Lucia':'LC', 'Cook Is.':'CK', 'W. Sahara':'EH',
  'Wallis and Futuna Is.':'WF', 'Fr. Polynesia':'PF', 'Fr. S. Antarctic Lands':'TF',
  'Åland':'AX', 'Eq. Guinea':'GQ', 'Dominican Rep.':'DO', 'Faeroe Is.':'FO',
  'Dem. Rep. Congo':'CD', Congo:'CG', 'Central African Rep.':'CF', Myanmar:'MM',
  'Bosnia and Herz.':'BA', 'Heard I. and McDonald Is.':'HM', 'Antigua and Barb.':'AG',
  'Ashmore and Cartier Is.':'AU'
}))
const names = new Map(Object.entries({
  'Indian Ocean Ter.':'Australian Indian Ocean Territories', 'N. Cyprus':'Northern Cyprus',
  'Ashmore and Cartier Is.':'Ashmore and Cartier Islands',
  'Hong Kong':'Hong Kong', 'Macao':'Macao', 'Myanmar':'Myanmar',
  'Dem. Rep. Congo':'DR Congo', 'Congo':'Republic of the Congo', 'Palestine':'Palestine'
}))
const alternate = new Map(Object.entries({
  'Hong Kong SAR':'HK', 'Vatican City State':'VA', 'Saint Barthélemy':'BL',
  'Saint Martin':'MF', 'Saint Pierre and Miquelon':'PM','Saint Kitts and Nevis':'KN',
  'Saint Vincent and the Grenadines':'VC', 'Burma':'MM', 'South Korea (Republic of Korea)':'KR'
}))
const byAtlas = new Map(), byCode = new Map()
const fold = value => value.trim().toLowerCase()
const flagFor = code => code ? String.fromCodePoint(...[...code].map(c=>0x1f1e6+c.charCodeAt(0)-65)) : ''

for(const {properties:{name:atlas}} of world.objects.countries.geometries) {
  const region = resolveCountry(codes.get(atlas) || atlas)
  const code = region?.code || ''
  const name = names.get(atlas) || region?.name || atlas
  const identity = {atlas, name, code, flag:flagFor(code)}
  byAtlas.set(fold(atlas),identity)
  byAtlas.set(fold(name),identity)
  if(code && atlas!=='Ashmore and Cartier Is.') byCode.set(code,identity)
}
for(const [alias,code] of alternate) byAtlas.set(fold(alias),byCode.get(code))

// When the gateway is abroad (e.g. Monaco via Nice), identify the actual
// travel destination while leaving the airport's coordinates untouched.
// Never guess a sovereign flag for an area with no corresponding ISO code.
export function countryIdentity(value) {
  const raw = typeof value==='string' ? value : value?.atlas || value?.country
  const label = typeof raw==='string' ? raw.trim() : ''
  const exact = byAtlas.get(fold(label))
  if(exact) return exact
  const region = resolveCountry(label)
  const code = region?.code || ''
  return byCode.get(code) || {atlas:'', name:region?.name || label, code, flag:flagFor(code)}
}

export function pinCaption(place) {
  const {name,flag,atlas} = countryIdentity(place)
  // Long multi-stop titles belong on the itinerary. Show only the first
  // locality and retain the full itinerary name in the accessible label.
  const city = place.name.split(/[:,;|(/]|\s+(?:and|&|\+|–|—|→)\s+/i)[0].trim()
  const cityLabel = city && fold(city)!==fold(name) && city!==place.id ? city : ''
  const line = [cityLabel, place.id].filter(Boolean).join(' · ')
  return {name:name || city || place.id, flag, atlas, line:place.via ? 'Via '+line : line}
}

export function shortlistSelection(atlas,airport,active,results){
 const matches=d=>countryIdentity(d).atlas===atlas&&(!airport||d.id===airport.id)
 if(active&&matches(active))return active
 return results.find(matches)
}
