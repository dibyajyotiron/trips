import {shift} from './planner.mjs'

export const sites = {skyscanner:'Skyscanner', wego:'Wego', google:'Google'}
export function directions(t) {
  const out = {from:t.origin,to:t.destination,date:t.start}
  if (t.tripType === 'oneway') return [out]
  const multi = t.tripType==='multi'
  return [out,{from:multi?t.secondOrigin:t.destination,to:multi?t.secondDestination:t.origin,date:t.end}]
}

const name = s => typeof s === 'string' && /^[\p{L}\p{M}\d .,'’&()+/-]{1,65}$/u.test(s.trim()) &&
  /\p{L}/u.test(s) && !/www\.|https?:|\/\//i.test(s) ? s.trim() : ''
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const times = /\b([01]?\d|2[0-3]):([0-5]\d)(?:\s*([ap])\.?m\.?)?\b(?:\s*\+([12])\b)?/ig
const flight = /\b((?!AM|PM)(?:[A-Z][A-Z0-9]|\d[A-Z]))[ -]?(\d{1,4}[A-Z]?)\b(?!:)/g
const price = /\b(?:AED|USD|EUR|INR)\s*[\d,.]+|(?:US\$|[₹€$])\s*[\d,.]+/gi
const basisHint = /\b(?:each|per (?:person|adult|travell?er|passenger)|pp)\b/i

function amount(s) {
  const raw = String(s).trim()
  if (!/^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2}|\d{1,2}(?:,\d{2}){1,2},\d{3})(?:\.\d\d?)?$/.test(raw)) return
  const value = Number(raw.replaceAll(',',''))
  if (value > 0 && value < 1e9) return value
}

function clockText([,hour,minute,period]) {
  if (period && (+hour > 12 || +hour === 0)) return ''
  const h = period ? +hour%12 + (period.toLowerCase()==='p'?12:0) : +hour
  return String(h).padStart(2,'0')+':'+minute
}

// A price ends one visible result. Don't combine multiple amounts or guess
// whether the quoted amount applies to one or all passengers.
function parseRow(row,trip) {
  if (row.length > 1600 || /[<>@\u202a-\u202e\u2066-\u2069]|https?:|www\./i.test(row)) return
  const fares = [...row.matchAll(price)]
  if (fares.length !== 1 || /\b(?:starting|from)\s+(?:AED|USD|EUR|INR|[₹€$])/i.test(row)) return
  const raw = fares[0][0]
  // Reject unsupported dollar signs, abbreviations and split digit groups.
  if ((raw.startsWith('$') && /[A-Z]/i.test(row[fares[0].index-1]||'')) ||
      /^(?:\s*\d|[a-z])/i.test(row.slice(fares[0].index+raw.length))) return
  const currency = raw.replace(/[\s\d,.]/g,'').toUpperCase()
  const value = amount(raw.replace(/^[^\d]+/,''))
  if (!value || ({'₹':'INR','€':'EUR','$':'USD','US$':'USD'}[currency] || currency)!==trip.currency) return
  const routes = directions(trip)
  if (routes.length===1 && /\b(?:round[ -]?trip|return)\b/i.test(row) ||
      routes.length===2 && /\bone[ -]?way\b/i.test(row)) return
  const dates = [...row.matchAll(/\b\d{4}-\d\d-\d\d\b/g)]
  if (dates.some(([date],i)=>date!==routes[i]?.date)) return
  const pairs = [...row.matchAll(/\b([A-Z]{3})\s*(?:→|–|−|-|to)\s*([A-Z]{3})\b/g)]
  if (pairs.some(([,a,b],i)=>a!==routes[i]?.from || b!==routes[i]?.to)) return
  const passengers = row.match(/\b(\d+)\s+adults?\b/i)
  if (passengers && Number(passengers[1])!==trip.adults) return
  const details = row.slice(0,fares[0].index).replace(/\b\d{4}-\d\d-\d\d\b/g,'').trim()
  const parts = details.split(/\s*[|\t]\s*/).filter(Boolean)
  const seller = parts.length > 1 && !parts.at(-1).includes(':') ? name(parts.pop()) : ''
  // A two-flight paste must show each direction separately. Outbound-only
  // search previews for return trips cannot represent a full itinerary.
  if (parts.length !== routes.length) return
  const legs = parts.map((part,i)=>{
    const [out,arr,extra] = [...part.matchAll(times)]
    if (!out || !arr || extra || out[4]) return
    // Skyscanner cards often separate each time from the airport by a newline.
    const airportAfter = time=>part.slice(time.index+time[0].length).match(/^\s+([A-Z]{3})\b/)?.[1]
    const from = airportAfter(out), to = airportAfter(arr)
    if (from && to && (from!==routes[i].from || to!==routes[i].to)) return
    const numbers = [...part.matchAll(flight)].map(([,code,n])=>code+' '+n)
    // Some result cards put the airline after the arrival time.
    const label = part.slice(0,out.index).trim() || part.slice(arr.index+arr[0].length)
      .split(/\b(?:\d+\s*h|nonstop|direct|\d+ stops?|[A-Z]{3}\s*[→–-])/i)[0]
    const airline = name(label.replace(flight,'').replace(/[–—,-]+$/,'').trim())
    const stop = part.match(/\b(?:non[ -]?stop|direct|(\d) stops?)\b/i)
    return {airline,numbers:numbers.join(', '),out:clockText(out),arr:clockText(arr),offset:arr[4]||'0',
      stops:stop?(stop[1]||'0'):''}
  })
  if (legs.some(l=>!l?.airline || !l.out || !l.arr)) return
  const each = basisHint.test(row), total = /\btotal\b/i.test(row)
  if (each && total && trip.adults>1) return
  return {legs,seller,amount:value,basis:each?'adult':total?'group':''}
}

export function parseFareRows(text,trip) {
  const rows = []
  let pending = '', skipped = 0
  for (const line of text.replace(/[\u00a0\u202f]/g,' ').split(/\r?\n/).map(s=>s.trim())) {
    if (/^(?:select|details|view deal|show details)$/i.test(line)) continue
    if (line) pending += (pending?' ':'')+line
    if (line && !line.match(price) && pending.length<1600) continue
    if (!pending) continue
    const entry = parseRow(pending,trip)
    if (entry) rows.push(entry)
    else skipped++
    pending=''
  }
  return {rows,skipped:skipped+Number(!!pending)}
}

// Only confirmed display fields survive the review. Never store pasted text,
// provider URLs, personal details or browser session information.
export function reviewedQuote(row,trip,provider,basis,links) {
  const {origin,destination,start,end,tripType,secondOrigin,secondDestination,currency,adults,market} = trip
  const routes = directions(trip)
  const value = amount(row.amount)
  const link = links.find(l=>l.kind==='flight' && l.id===provider)
  if (!Object.hasOwn(sites,provider) || !link || !value || routes.length!==row.legs.length ||
      !['adult','group'].includes(basis) || (adults>1 && row.basis && row.basis!==basis) ||
      (row.seller && !name(row.seller))) return
  const legs = []
  for (const [i,{from,to,date}] of routes.entries()) {
    const {out,arr,airline,numbers,offset,stops} = row.legs[i]
    const flightNumbers = numbers.trim()?numbers.toUpperCase().split(/\s*,\s*/):[]
    if (!name(airline) || !clock.test(out) || !clock.test(arr) || !['-1','0','1','2'].includes(offset) ||
        !/^\d?$/.test(stops) || flightNumbers.some(n=>!/^(?:[A-Z][A-Z\d]|\d[A-Z])[ -]?\d{1,4}[A-Z]?$/.test(n))) return
    legs.push({from,to,departure:date+'T'+out,arrival:shift(date,+offset)+'T'+arr,
      airlines:[name(airline)],flightNumbers,...(stops!==''&&{stops:+stops})})
  }
  const total = Math.round(value*100)*(basis==='adult'?adults:1)/100
  return {origin,destination,start,...(end&&{end}),tripType,...(tripType==='multi'&&{secondOrigin,secondDestination}),
    adults,currency,market,kind:'flight',provider:sites[provider],sourceType:'import',oneWay:tripType==='oneway',
    roundTrip:tripType==='return',seller:name(row.seller),total,...(basis==='adult'&&{perAdult:value,estimated:adults>1}),
    airlines:[...new Set(legs.flatMap(l=>l.airlines))],legs,url:link.url,linkType:'search'}
}
