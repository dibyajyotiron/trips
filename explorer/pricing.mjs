// Join optional supplier searches after the plan has passed the research
// validator. Never forward profile details, cookies, citations or model text.
import { validatePriceTrip } from './providers.mjs'
import { providerLinks } from './provider-links.mjs'
import { originMarket } from './markets.mjs'

const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value

function supplierInput(body, target, selected, route) {
  const { origin, originName, adults = 1, currency = 'INR', flex = 0 } = body
  if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lng)) return
  const useOriginal = selected && target.start == null && target.end == null
  const { start, end } = useOriginal ? body : target
  if (![start, end, body.start, body.end].every(validDay) ||
      !Number.isInteger(flex) || flex < 0 || flex > 365 ||
      Math.abs(Date.parse(start) - Date.parse(body.start)) > flex * 86400000 ||
      Date.parse(end) - Date.parse(body.end) !== Date.parse(start) - Date.parse(body.start)) return
  return validatePriceTrip({
    origin, market: body.market ?? originMarket(origin), originCity: originName || undefined, destination: target.id, city: target.name, country: target.country,
    lat: target.lat, lng: target.lng, start, end, adults, rooms: Math.ceil(adults / 2), currency,
    ...(route?.returnAirport && { returnAirport: route.returnAirport }),
    ...(route?.bases?.length > 1 && { multiStop: true })
  })
}

function matching(q, trip) {
  return q && ((q.kind === 'flight' && (!trip.returnAirport || trip.returnAirport === trip.destination)) ||
    (q.kind === 'hotel' && !trip.multiStop && q.rooms === trip.rooms &&
      (q.nights === undefined || q.nights === trip.nights))) &&
    Number.isFinite(q.total) && q.total > 0 && q.currency === trip.currency &&
    q.start === trip.start && q.end === trip.end && q.adults === trip.adults &&
    (q.origin === undefined || q.origin === trip.origin) &&
    (q.market === undefined || q.market === trip.market) &&
    (q.destination === undefined || q.destination === trip.destination)
}

function mergeQuotes(web, supplier, trip) {
  const distinct = new Map()
  for (const q of [...supplier, ...web]) {
    if (!matching(q, trip)) continue
    const key = JSON.stringify([q.kind, q.provider, q.title, q.total, q.url, q.seller, q.legs, q.airlines])
    if (!distinct.has(key)) distinct.set(key, q)
  }
  return [...distinct.values()].sort((a, b) =>
    a.kind.localeCompare(b.kind) || Number(!!(a.partial || a.subtotal)) - Number(!!(b.partial || b.subtotal)) ||
    Number(a.sourceType !== 'supplier') - Number(b.sourceType !== 'supplier') || a.total - b.total)
}

export function withPrices(research, comparePrices, providerStatus) {
  return async function pricedResearch(req, body, signal) {
    const result = await research(req, body, signal)
    signal?.throwIfAborted()
    const mode = body.mode ?? 'discover'
    if (!['discover', 'country', 'prices'].includes(mode)) return result
    // A manual selection can already have a separate, in-flight supplier
    // check. Do not issue a second paid lookup as the guide finishes.
    if (mode === 'prices' && body.partnerCheck === 'separate') return result
    let providers
    try { providers = providerStatus() } catch { providers = [] }
    const available = providers.some(p => p.configured)
    const queried = new Set()
    const selected = mode === 'prices'

    async function enrich(data, destination) {
      const route = data.route || destination?.route
      const split = route?.returnAirport && route.returnAirport !== destination?.id
      const multiple = route?.bases?.length > 1
      if (split || multiple) {
        const relevant = kind => !(kind === 'flight' && split || kind === 'hotel' && multiple)
        data = { ...data, quotes: (data.quotes || []).filter(q => relevant(q.kind)) }
      }
      const fallback = (status, note, links = []) => ({
        ...data, links,
        sourcesStatus: providers.map(({ id, name, configured }) => configured
          ? { id, name, status, note }
          : { id, name, status: 'unconfigured', note: 'Open the supplier search to check prices.' })
      })
      let trip
      try { trip = supplierInput(body, destination, selected, route) } catch { /* Preserve research below. */ }
      if (!trip || queried.has(trip.destination)) {
        return fallback('unavailable', 'Supplier search unavailable for these trip details.')
      }
      queried.add(trip.destination)
      const links = providerLinks(trip)
      if (split && multiple) return fallback('unavailable', 'Use the multi-city search and check each stay separately.', links)
      if (!available) return fallback('unconfigured', '', links)
      try {
        const extra = await comparePrices(trip, signal)
        signal?.throwIfAborted()
        const quotes = mergeQuotes(data.quotes || [], extra.quotes, trip)
        const hasSupplier = quotes.some(q => q.sourceType === 'supplier')
        return { ...data, quotes, links, sourcesStatus: extra.sources,
          ...(selected && hasSupplier && { note: 'Supplier prices may change. Check taxes, fees and final totals before booking.' }) }
      } catch {
        signal?.throwIfAborted()
        return fallback('error', 'Could not refresh supplier prices.', links)
      }
    }

    if (selected) return enrich(result, body.destination)
    const destinations = result.destinations.slice()
    // Process two destinations at a time and retain ChatGPT's original rank.
    let next = 0
    async function worker() {
      while (next < Math.min(destinations.length, 8)) {
        signal?.throwIfAborted()
        const i = next++
        destinations[i] = await enrich(destinations[i], destinations[i])
      }
    }
    await Promise.all([worker(), worker()])
    return { ...result, destinations }
  }
}
