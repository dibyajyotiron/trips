import { marketFor } from './markets.mjs'
import { enrichLeg } from './flight-details.mjs'

const airport = x => typeof x === 'string' && /^[A-Z]{3}$/.test(x)
const validDate = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x
const pad = n => String(n).padStart(2,'0')

// Only the server's resolved Google airport lists may broaden a request.
// A trip from the client supplies the two switches, never the airport lists.
function airportGroups(trip,{origins,destinations}) {
  const expand = trip.tripType === 'oneway' ||
    (trip.tripType === 'return' && (!trip.returnAirport || trip.returnAirport === trip.destination))
  const side = (primary,enabled,places) => {
    if (!expand || enabled !== true || places === undefined) return [primary]
    if (!Array.isArray(places) || places.length > 5 || places[0] !== primary ||
        !places.every(airport)) return
    return [...new Set(places)]
  }
  const from = side(trip.origin,trip.nearOrigin,origins)
  const to = side(trip.destination,trip.nearDestination,destinations)
  if (!from || !to) return
  // Avoid listing one airport as both endpoints on short regional routes.
  return [from.filter((v,i)=>!i || !to.includes(v)),to.filter((v,i)=>!i || !from.includes(v))]
}

export function googleFlightSearchUrl(trip,options={}) {
  return encodeSearch(trip,airportGroups(trip,options))
}

function encodeSearch(trip,groups) {
  if (!groups) return
  const {origin, destination, start, end, adults = 1, currency = 'INR',
    tripType = 'return', returnAirport = destination, secondOrigin, secondDestination} = trip
  const from = tripType === 'multi' ? secondOrigin : returnAirport
  const to = tripType === 'multi' ? secondDestination : origin
  const one = tripType === 'oneway'
  if (!['oneway','return','multi'].includes(tripType) || !airport(origin) || !airport(destination) ||
      origin === destination || !validDate(start) || !Number.isInteger(adults) || adults < 1 || adults > 9 ||
      !airport(currency) || (!one && (!airport(from) || !airport(to) || from === to || !validDate(end) ||
      end < start || (tripType === 'return' && start === end)))) return
  // Share links repeat origin and destination fields within one dated leg.
  // Five choices per side keep each leg at or below 82 bytes.
  const leg = (date, a, b) => {
    const data = '\x12\x0a' + date + a.map(v=>'\x6a\x05\x12\x03'+v).join('') +
      b.map(v=>'\x72\x05\x12\x03'+v).join('')
    return '\x1a' + String.fromCharCode(data.length) + data
  }
  const type = one ? 2 : tripType === 'multi' || from !== destination ? 3 : 1
  const [out,arrive] = groups
  const bytes = leg(start,out,arrive) + (one ? '' : type === 3 ? leg(end,[from],[to]) : leg(end,arrive,out)) +
    '\x40\x01'.repeat(adults) + '\x48\x01\x98\x01' + String.fromCharCode(type)
  const tfs = btoa(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '')
  return 'https://www.google.com/travel/flights?' + new URLSearchParams({tfs, gl:marketFor(trip), hl:'en', curr:currency})
}

const regions = new Intl.DisplayNames('en', {type:'region'})
const dayLabel = new Intl.DateTimeFormat('en-US', {timeZone:'UTC',weekday:'short',month:'short',day:'numeric'})

// Fail closed on consent, verification, unsupported markets or a changed form.
// The selected labels are distinct from the other choices in each menu.
function matchesForm(html, trip) {
  const {adults, currency, start, end, tripType} = trip
  const chosen = field => html.split('aria-label="Change ' + field + '."',2)[1]?.slice(0,500)
    .match(/^>(?:<\/?span\b[^>]*>|\s)*([^<]+)/)?.[1]
  const location = html.match(/>Location<\/span>(?:&#8203;|\s)*<span\b[^>]*>([^<]+)<\/span>/)?.[1]
  const day = (name,date) => html.includes('value="' + dayLabel.format(new Date(date)) + '" placeholder="' + name + '"')
  return chosen('ticket type') === (tripType === 'oneway' ? 'One way' : 'Round trip') &&
    chosen('seating class') === 'Economy' && location === regions.of(marketFor(trip)) &&
    html.includes('aria-label="Currency ' + currency + '"') &&
    html.includes('aria-label="' + adults + (adults === 1 ? ' passenger' : ' passengers') + ', change number of passengers."') &&
    html.includes('aria-valuenow="' + adults + '" aria-label="Number of adult passengers"') &&
    day('Departure',start) && (tripType === 'oneway' || day('Return',end))
}

// Read only the JSON array already shipped with the public landing page.
// Never evaluate scripts, reuse selection tokens or request a booking page.
function listings(html,trip,groups) {
  const marker = "AF_initDataCallback({key: 'ds:1',"
  const header = html.indexOf(marker)
  if (header < 0) return []
  const begin = html.indexOf('data:[',header)
  const end = html.indexOf(', sideChannel:',begin)
  if (begin < 0 || begin-header > 200 || end <= begin || end-begin > 2_000_000) return []
  const data = JSON.parse(html.slice(begin+5,end))
  const expected = [groups]
  if (trip.tripType === 'return') expected.push([groups[1],groups[0]])
  const routes = data?.[1]
  const matches = (codes,places) => Array.isArray(places) && places.length === codes.length &&
    codes.every(code=>places.some(place=>place?.[0] === code))
  if (!Array.isArray(routes) || routes.length !== expected.length ||
      !expected.every((pair,i) => pair.every((codes,j) => matches(codes,routes[i]?.[j]?.[0])))) return []
  // Google's initial page separates top picks and other available flights.
  return [data[2]?.[0],data[3]?.[0]].flatMap(rows => Array.isArray(rows) ? rows : [])
}

function local(date,time) {
  if (!Array.isArray(date) || date.length !== 3 || !date.every(Number.isInteger) ||
      !Array.isArray(time) || time.length > 2) return
  const [y,m,d] = date
  const day = y + '-' + pad(m) + '-' + pad(d)
  // Google omits zeroes in the hour/minute pair, e.g. [13] or [null,15].
  const h = time[0] ?? 0, min = time[1] ?? 0
  if (validDate(day) && Number.isInteger(h) && h >= 0 && h < 24 && Number.isInteger(min) && min >= 0 && min < 60)
    return day + 'T' + pad(h) + ':' + pad(min)
}

function schedule(info,trip,[origins,destinations]) {
  if (!Array.isArray(info)) return
  const [,airlines,parts,from,depDate,depTime,to,arrDate,arrTime,minutes] = info
  const departure = local(depDate,depTime), arrival = local(arrDate,arrTime)
  if (!origins.includes(from) || !destinations.includes(to) || departure?.slice(0,10) !== trip.start || !arrival ||
      !Number.isInteger(minutes) || minutes <= 0 || minutes > 7*1440 ||
      !Array.isArray(airlines) || !airlines.length || airlines.length > 10 ||
      !airlines.every(name => typeof name === 'string' && name.trim() && name.length <= 80 &&
        !/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|https?:|www\./i.test(name)) ||
      !Array.isArray(parts) || !parts.length || parts.length > 10 ||
      parts[0]?.[3] !== from || parts.at(-1)?.[6] !== to) return
  const flightNumbers = [], via = []
  for (const [i,part] of parts.entries()) {
    if (!airport(part?.[3]) || !airport(part?.[6]) || (i && parts[i-1][6] !== part[3])) return
    if (i) via.push(part[3])
    const carrier = part[22]?.[0], number = part[22]?.[1]
    if (!/^[A-Z0-9]{2,3}$/.test(carrier) || !/^\d{1,5}[A-Z]?$/.test(number)) return
    flightNumbers.push(carrier + ' ' + number)
  }
  const segments = parts.map((part,i)=>({
    from:part[3],to:part[6],departure:local(part[20],part[8]),arrival:local(part[21],part[10]),
    minutes:part[11],aircraft:part[17],flightNumber:flightNumbers[i],carrierCode:part[22][0],
    airline:part[22][3] || (airlines.length===1 ? airlines[0] : undefined)
  }))
  const connections = Array.isArray(info[13]) ? info[13].map(s=>
    s?.[1]===s?.[2] && s ? {airport:s[1],minutes:s[0]} : undefined) : []
  return enrichLeg({from,to,departure,arrival,minutes,stops:parts.length-1,airlines,flightNumbers,via},
    segments,{connections})
}

function publicQuotes(html,trip,url,groups) {
  if (!matchesForm(html,trip)) return []
  const {origin,destination,start,end,tripType,currency,adults} = trip
  const oneWay = tripType === 'oneway', checkedAt = new Date().toISOString()
  const quotes = [], seen = new Set()
  for (const row of listings(html,trip,groups)) {
    const price = row?.[1]?.[0], total = price?.[1]
    if (!Array.isArray(price) || price[0] != null || !Number.isSafeInteger(total) || total < 1 ||
        row?.[4]?.[6]?.[1] !== adults) continue
    const leg = schedule(row[0],trip,groups)
    if (!leg) continue
    const key = JSON.stringify([leg,total])
    if (seen.has(key)) continue
    seen.add(key)
    quotes.push({id:'google-public-' + quotes.length, provider:'Google', sourceType:'public', kind:'flight',
      origin,destination,start,tripType,oneWay,...(!oneWay && {end}),market:marketFor(trip),currency,adults,
      ...(trip.nearOrigin === true && {nearOrigin:true}),
      ...(trip.nearDestination === true && {nearDestination:true}),
      title:leg.airlines[0] + ' · ' + leg.from + ' – ' + leg.to,
      total,airlines:leg.airlines,legs:[leg],url,linkType:'search',checkedAt,partial:!oneWay,
      note:oneWay ? 'Google Flights listed this group price. Confirm the seller, bags and final total.' :
        'Round-trip preview. Select a return on Google Flights to confirm this price.'})
  }
  return quotes.sort((a,b) => a.total - b.total)
}

const pageLimit = 6_000_000
async function readPage(response) {
  if (!response.ok || response.redirected || !/^text\/html\b/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > pageLimit) {
    await response.body?.cancel()
    return ''
  }
  const decoder = new TextDecoder()
  let html = '', size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > pageLimit) return ''
    html += decoder.decode(chunk,{stream:true})
  }
  return html + decoder.decode()
}

// A single explicit check, never a date scan. Do not follow redirects, retain
// cookies, retry a refusal or fall back to a different market or route.
export async function googlePublicFares(trip, {fetchImpl=fetch,signal,origins,destinations}={}) {
  const groups = airportGroups(trip,{origins,destinations})
  const url = encodeSearch(trip,groups)
  if (!url || trip.scan || !['oneway','return'].includes(trip.tripType) ||
      (trip.tripType === 'return' && trip.returnAirport && trip.returnAirport !== trip.destination))
    return {status:'unavailable',quotes:[],note:'Choose one date for a one-way or round-trip search.'}
  try {
    const timeout = AbortSignal.timeout(15000)
    const response = await fetchImpl(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
      cache:'no-store',headers:{accept:'text/html'},signal:signal ? AbortSignal.any([signal,timeout]) : timeout})
    const html = await readPage(response)
    if (response.status === 429) return {status:'unavailable',searchUrl:url,quotes:[],note:'Google Flights paused requests. Try again later.'}
    const quotes = html ? publicQuotes(html,trip,url,groups) : []
    if (quotes.length) return {status:'ok',searchUrl:url,quotes,note:trip.tripType === 'oneway' ?
      'Initial Google Flights listings for your group. Recheck the final price.' :
      'Outbound previews. Choose a return flight to confirm each fare.'}
    return {status:'empty',searchUrl:url,quotes:[],note:'No matching public fares. Check Google Flights for more results.'}
  } catch {
    return {status:'error',searchUrl:url,quotes:[],note:'Google Flights could not return a readable fare list.'}
  }
}
