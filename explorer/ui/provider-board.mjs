// Every quote reaching the board has already passed the exact trip, currency
// and party checks in fare-search. The view keeps provisional results apart.
export const providerNames = ['Wego', 'Skyscanner', 'Google Flights']
export const siteName = ({provider}) => provider === 'Google' ? 'Google Flights' : provider || 'Other'
const unique = names => [...new Set(names.filter(Boolean))]
const normal = text => text.trim().toUpperCase().replace(/\s+/g, ' ')
const price = (a,b) => a.total-b.total || Number(!!a.estimated)-Number(!!b.estimated)

function connections(leg) {
  if (leg.via?.length) return leg.via
  if (leg.segments?.length) return leg.segments.slice(1).map(s=>s.from)
  return leg.layovers?.map(l=>l.airport) || []
}

function identity(leg,offer) {
  const ids = (leg.flightNumbers || []).map(n => normal(n).replace(/[ -]/g, ''))
  const numbered = ids.length === leg.stops+1 && ids.every(n => /^(?:[A-Z][A-Z\d]|\d[A-Z]|[A-Z]{3})\d+[A-Z]?$/.test(n))
  const airlines = leg.airlines?.length ? leg.airlines : offer.airlines || []
  const code = typeof leg.carrierCode==='string' ? normal(leg.carrierCode) : ''
  const via = connections(leg)
  const segments = leg.segments?.length && JSON.stringify(leg.segments.map(s=>
    [s.from,s.to,s.departure?.slice(0,16),s.arrival?.slice(0,16)]))
  const waits = leg.layovers?.map(l=>l.airport+'-'+l.minutes).join()
  return {ids:ids.join(),numbered,via:via.join(),complete:via.length===leg.stops,
    code:/^(?:[A-Z][A-Z\d]|\d[A-Z])$/.test(code) ? code : '',nonstop:leg.stops===0,
    airline:airlines.length===1 ? normal(airlines[0]) : '',segments,waits}
}

// A date or departure time alone doesn't identify a flight. Match airport-local
// times for every direction and never equate two possible connections on time alone.
function schedule(quote) {
  if (!quote.legs?.length || !quote.legs.every(l => l.from && l.to && Number.isInteger(l.stops) &&
    [l.departure,l.arrival].every(time => /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(time)))) return
  return JSON.stringify(quote.legs.map(l => [l.from,l.to,l.departure.slice(0,16),l.arrival.slice(0,16),l.stops]))
}

function compatible(a,b) {
  const sameSiteId = a.site===b.site && a.id && b.id
  if (sameSiteId && a.id!==b.id) return false
  return a.legs.every((leg,i) => {
    const other = b.legs[i]
    if (leg.via && other.via && leg.via!==other.via) return false
    if (leg.segments && other.segments && leg.segments!==other.segments) return false
    if (leg.waits && other.waits && leg.waits!==other.waits) return false
    if (leg.ids && other.ids && leg.ids!==other.ids) return false
    if (leg.numbered && other.numbered) return true
    const bothCoded = leg.code && other.code
    if (bothCoded && leg.code!==other.code) return false
    if (sameSiteId) return true
    if (!leg.complete || !other.complete) return false
    // One explicit carrier code identifies a nonstop carrier across marketing
    // names. On connections it can describe only the first segment.
    if (leg.nonstop && other.nonstop && bothCoded) return true
    return leg.airline && leg.airline===other.airline
  })
}

function sum(legs,field) {
  return legs.length && legs.every(l => Number.isFinite(l[field])) ?
    legs.reduce((sum,l) => sum+l[field],0) : Infinity
}

function priceSummary(offers) {
  const bySite = new Map()
  for (const v of offers) if (!bySite.has(siteName(v))) bySite.set(siteName(v),v)
  return {offers,bySite,total:offers[0].total}
}

function summarize(offers,key) {
  const prices=priceSummary(offers)
  // Keep matching schedule data even when the traveller later narrows the list
  // to one agency. Bags, fees and fare rules always belong to individual quotes.
  const legs = (offers[0].legs || []).map((leg,i) => {
    const matches=offers.map(v=>v.legs[i])
    const result={...leg,minutes:matches.find(l=>l.minutes)?.minutes}
    for(const field of ['airlines','flightNumbers','carrierCode','segments','layovers','aircraft']){
      const detail=matches.find(l=>l[field]?.length)
      if(detail)result[field]=detail[field]
    }
    if(!result.airlines?.length)result.airlines=offers[0].airlines||[]
    const via=matches.map(connections).find(v=>v.length)
    if(via)result.via=via
    return result
  })
  const carriers = unique(offers.flatMap(v => v.airlines?.length?v.airlines:(v.legs || []).flatMap(l=>l.airlines || [])))
  const matchedByTime = prices.bySite.size>1 && offers.some(v => v.legs.some(l => !identity(l,v).numbered))
  return {key,legs,carriers,...prices,minutes:sum(legs,'minutes'),stops:sum(legs,'stops'),
    departure:legs[0]?.departure || '',matchedByTime}
}

export function groupFlights(quotes) {
  const buckets = new Map()
  for (const quote of quotes) {
    const time = schedule(quote)
    const legs = (quote.legs || []).map(l=>identity(l,quote))
    const id = quote.scheduleId, site = siteName(quote)
    const known = id || legs.every(l => l.numbered || (l.complete && (l.airline || (l.nonstop && l.code))))
    const key = time && known ? time : Symbol()
    if (!buckets.has(key)) buckets.set(key,new Map())
    const bucket = buckets.get(key)
    // Hundreds of sellers can share one flight. Match each schedule variant once.
    const signature = JSON.stringify([site,id,legs])
    if (!bucket.has(signature)) bucket.set(signature,{site,id,legs,offers:[]})
    bucket.get(signature).offers.push(quote)
  }
  const rows = []
  for (const [time,bucket] of buckets) {
    const variants = [...bucket.values()], groups = new Map()
    for (const v of variants) {
      // Match only when both sides agree on the full set of candidates. If
      // two flights fit an unnumbered listing, all three remain distinct.
      const candidates = variants.flatMap((w,i) => w===v || compatible(v,w) ? [i] : []).join()
      if (!groups.has(candidates)) groups.set(candidates,[])
      groups.get(candidates).push(...v.offers)
    }
    for (const group of groups.values()) {
      const v=group[0]
      const key=JSON.stringify([time,siteName(v),v.scheduleId,v.legs?.map(l=>identity(l,v)),typeof time==='symbol'?rows.length:null])
      rows.push(summarize(group.sort(price),key))
    }
  }
  return rows
}

export function selectFlights(groups,{airline='',seller='',stops='',order='price'}={}) {
  const matches = seller ? groups.flatMap(g => {
    const offers = g.offers.filter(v => v.seller===seller)
    return offers.length ? [{...g,...priceSummary(offers)}] : []
  }) : groups
  return matches.filter(g => (!airline || g.carriers.includes(airline)) &&
    (!stops || (stops === 'direct' ? g.stops === 0 : g.stops > 0 && Number.isFinite(g.stops))))
    .sort((a,b) => {
      const diff = order === 'departure' ? (a.departure || '9999').localeCompare(b.departure || '9999') :
        ['minutes','stops'].includes(order) ? a[order]-b[order] : 0
      return diff || a.total-b.total || a.minutes-b.minutes
    })
}
