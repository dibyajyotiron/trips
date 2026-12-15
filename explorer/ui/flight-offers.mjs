import { eligibleFlightQuote, matchesFlightSearch } from './planner.mjs'

// Search previews and web references are never ranked as bookable options.
// Keep outbound-only previews only when their leg agrees with the actual trip.
export function flightOffers(d, q, order = 'price') {
  const fares = [], previews = [], references = []
  for (const v of d.quotes || []) {
    if (eligibleFlightQuote(v, d, q)) {
      if (v.sourceType === 'supplier') fares.push(v)
      else references.push(v)
      continue
    }
    if (v?.sourceType !== 'supplier' || !v.partial || v.subtotal) continue
    if (!matchesFlightSearch({ ...v, partial: false }, d, q)) continue
    if (!Array.isArray(v.legs) || !v.legs.length || v.legs.length > 2) continue
    if (v.legs.every((leg, i) => leg?.from === (i ? d.id : q.origin) &&
      leg.to === (i ? q.origin : d.id) && typeof leg.departure === 'string' && leg.departure.slice(0, 10) === (i ? d.end : d.start))) previews.push(v)
  }
  const price = (a, b) => a.total - b.total
  const rank = (v, key) => v.legs?.length === 2 && v.legs.every(l => Number.isFinite(l[key]))
    ? v.legs[0][key] + v.legs[1][key] : Infinity
  if (['minutes', 'stops'].includes(order)) fares.sort((a, b) => rank(a, order) - rank(b, order) || price(a, b))
  else fares.sort(price)
  return { fares, previews: previews.sort(price), references: references.sort(price) }
}

// Earlier saved results can also contain legacy links in the list of sources.
export function obsoleteWegoLink(u) {
  return /(^|\.)wego\.(com|co\.in|ae)$/i.test(u.hostname) &&
    (/^\/flights\/[a-z]{3}\/[a-z]{3}\/?$/i.test(u.pathname) || /cheapest-flights-/i.test(u.pathname))
}

export function flightLink(offer, searches) {
  const source = String(offer.provider || '').toLowerCase()
  const fallback = searches.find(l => source.startsWith(l.id))
  try {
    const u = new URL(offer.url)
    // Saved Trips 2.2 searches may contain generated Wego SEO slugs that 404.
    if (u.protocol === 'https:' && !u.username && !u.password &&
      !obsoleteWegoLink(u)) return u.href
  } catch {}
  return fallback?.url
}

export function duration(minutes) {
  if (!Number.isInteger(minutes) || minutes <= 0) return ''
  return [minutes >= 60 && Math.floor(minutes / 60) + 'h', minutes % 60 && minutes % 60 + 'm'].filter(Boolean).join(' ')
}

// The provider supplies local times in each airport's time zone. Calendar
// offsets must not depend on the time zone where Trips is running.
export function dayOffset(leg) {
  if (!leg.departure || !leg.arrival) return ''
  const days = (Date.parse(leg.arrival.slice(0, 10)) - Date.parse(leg.departure.slice(0, 10))) / 86400000
  return Number.isInteger(days) && days !== 0 ? (days > 0 ? '+' : '') + days : ''
}
