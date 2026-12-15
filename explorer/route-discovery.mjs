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
  const result = { from: from.name, country: from.country, leads }
  if (trip.nights >= 14) {
    // Longer trips need more than a list of nearby airports. Show the model
    // where it can investigate a through route, including both endpoints.
    const groups = new Map()
    for (const airport of airports) {
      const key = countryKey(airport.country)
      if (key === countryKey(from.country) || wasShown(trip.recentDestinations, airport)) continue
      const line = geography(from, airport)
      if (line.km > radius * 1.6) continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ airport, km: line.km })
    }
    result.regionalOptions = [...groups.values()].filter(group => group.length >= 3)
      .map(group => {
        group.sort((a,b) => a.km - b.km)
        return {country: group[0].airport.country, nearestKm: group[0].km,
          gateways: group.slice(0, 7).map(({airport}) => airport.id + ' ' + airport.name)}
      }).sort((a,b) => a.nearestKm - b.nearestKm)
  }
  return result
}

export function routeInfo(trip, target, explanation) {
  const from = departure(trip.origin)
  const line = from && geography(from, target)
  const fallback = line?.km ? target.name + ' lies ' + line.bearing + ' of ' + from.name + '. Check scheduled service to ' + target.id + '.'
    : 'Check schedules from ' + trip.origin + ' to ' + target.id + ' for these dates.'
  return { routeReason: explanation || fallback, distanceKm: line?.km ?? null }
}

// A repeat is a tie-breaker unless the traveller explicitly asks for new
// countries. A normal search may still return excellent prior suggestions.
export function rankRoutes(destinations, trip, tiers) {
  const scoped = trip.mode === 'country'
  const countries = new Set()
  const order = destinations.map((pick, index) => ({
    pick, index, repeated: !scoped && !!wasShown(trip.recentDestinations, pick)
  })).filter(item => !item.repeated || !trip.alternatives)
  const weighted = order.every(({pick}) => tiers.has(pick) && pick.distanceKm != null)
  function style(pick) {
    if (trip.nights < 14 || !pick.route?.bases?.length) return 0
    const count = pick.route.bases.length
    if (trip.routeStyle === 'one') return count === 1 ? 2 : -1
    if (count < 2) return 0
    const ideal = trip.routeStyle === 'slow' ? 12 : 7
    return 1 + Math.min(ideal, trip.nights/count) / Math.max(ideal, trip.nights/count)
  }
  order.sort((a,b) => (weighted && tiers.get(a.pick) - tiers.get(b.pick)) ||
    style(b.pick) - style(a.pick) || Number(a.repeated) - Number(b.repeated) ||
    (!scoped && weighted && a.pick.distanceKm - b.pick.distanceKm) || a.index - b.index)
  if (scoped) return order.slice(0, 6).map(item => item.pick)
  return order.flatMap(({pick}) => {
    const key = countryKey(pick.country)
    if (countries.has(key)) return []
    countries.add(key)
    return [pick]
  }).slice(0, 8)
}
