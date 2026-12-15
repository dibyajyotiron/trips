// Geography is computed from the selected airport's city, not the passport,
// residence or booking market. No sample fares, schedules or made-up routes.
import { entryOffice } from './entry-office.mjs'
import { airports } from './ui/gateways.mjs'
import { resolveCountry } from './ui/countries.mjs'

const byCode = new Map(airports.map(airport => [airport.id, airport]))
export const departure = id => byCode.get(id)
export const countryKey = country => resolveCountry(country)?.code ?? country.toLowerCase().trim()

const radians = Math.PI / 180
const directions = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
function geography(from, to) {
  const a = from.lat * radians, b = to.lat * radians, lon = (to.lng - from.lng) * radians
  const h = Math.sin((a-b)/2)**2 + Math.cos(a) * Math.cos(b) * Math.sin(lon/2)**2
  const km = Math.round(12742 * Math.asin(Math.sqrt(Math.min(1, h))))
  const bearing = Math.atan2(Math.sin(lon) * Math.cos(b),
    Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(lon)) / radians
  return { km, bearing: directions[(Math.round(bearing / 45) + 8) % 8] }
}

function wasShown(recent, location) {
  return recent?.some(d => d.id === location.id || countryKey(d.country) === countryKey(location.country))
}

// Seek countries in distinct directions and ranges. These are search leads,
// never a whitelist. Even an excellent local gateway can lack scheduled service.
export function searchGeography(trip) {
  const from = departure(trip.origin)
  if (!from) return
  const radius = trip.nights <= 3 ? 1700 : trip.nights <= 7 ? 3100 : trip.nights <= 14 ? 4800 : 6500
  const abroad = airports.filter(a => countryKey(a.country) !== countryKey(from.country) &&
    !wasShown(trip.recentDestinations, a))
    .map(a => ({ country: a.country, ...geography(from, a) }))
    .filter(item => item.km <= radius * 1.6)
  const used = new Set(), leads = []
  for (const band of [0.34, 0.85]) {
    const sectors = new Set()
    // Prefer directions with an identified immigration authority for research.
    const delta = item => Math.abs(item.km - radius * band) + (entryOffice(item.country) ? 0 : radius * 0.28)
    for (const item of abroad.sort((a, b) => delta(a) - delta(b))) {
      const key = countryKey(item.country)
      if (used.has(key) || sectors.has(item.bearing)) continue
      sectors.add(item.bearing)
      used.add(key)
      leads.push(item)
      if (sectors.size === 5) break
    }
  }
  return { from: from.name, country: from.country, leads }
}

export function routeInfo(trip, target, explanation) {
  const from = departure(trip.origin)
  const line = from && geography(from, target)
  const fallback = line?.km ? target.name + ' lies ' + line.bearing + ' of ' + from.name + '. Check scheduled service to ' + target.id + '.'
    : 'Check schedules from ' + trip.origin + ' to ' + target.id + ' for these dates.'
  return { routeReason: explanation || fallback, distanceKm: line?.km ?? null }
}

// Rank by fit, then by straight-line distance within a tier. If the response
// omitted tiers, preserve the model's order. New countries always come first.
export function rankRoutes(destinations, trip, tiers) {
  if (trip.mode === 'country') return destinations.slice(0, 3)
  const countries = new Set()
  const order = destinations.map((pick, index) => ({
    pick, index, repeated: !!wasShown(trip.recentDestinations, pick)
  })).filter(item => !item.repeated || !trip.alternatives)
  const weighted = order.every(({ pick }) => tiers.has(pick) && pick.distanceKm != null)
  order.sort((a,b) => Number(a.repeated) - Number(b.repeated) ||
    (weighted && (tiers.get(a.pick) - tiers.get(b.pick) ||
      a.pick.distanceKm - b.pick.distanceKm)) || a.index - b.index)
  let alreadyRepeated = false
  return order.flatMap(({pick, repeated}) => {
    const key = countryKey(pick.country)
    if (countries.has(key) || (repeated && alreadyRepeated)) return []
    if (repeated) alreadyRepeated = true
    countries.add(key)
    return [pick]
  }).slice(0, 5)
}
