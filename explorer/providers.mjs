// Server only. Each call prices one validated destination and date pair.
// No background lookups, arbitrary URLs or client keys.
import { setTimeout as wait } from 'node:timers/promises'
import { googleFlights, skyFlights, wegoFlights, wegoLegs, matchesRoute } from './flight-adapters.mjs'
import { providerLinks } from './provider-links.mjs'
import { registerHotelPhoto } from './media.mjs'

const currencies = new Set(Intl.supportedValuesOf('currency'))
// One Wego results page. Increasing the card count does not increase the
// number of polls, search creations, or paid itinerary-detail requests.
const flightLimit = 50
const code = x => typeof x === 'string' && /^[A-Z]{3}$/.test(x)
const date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x
const label = x => typeof x === 'string' && x.trim() && x.length <= 100 && !/[\u0000-\u001f\u007f]/.test(x)
const locationName = x => label(x) && /\p{L}/u.test(x) &&
  !/[<>\u202a-\u202e\u2066-\u2069]|https?:|www\.|[a-z]+:\/\//i.test(x)
const positive = x => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= Number.MAX_SAFE_INTEGER / 100
const present = x => typeof x === 'string' && x.trim().length > 0

export function validatePriceTrip(input) {
  const { origin, destination, city, country, originCity, start, end, adults, rooms, currency, lat, lng, market = 'IN', returnAirport, multiStop } = input || {}
  const nights = date(start) && date(end) && (Date.parse(end) - Date.parse(start)) / 86400000
  // Allow same-day departures anywhere on Earth. Supplier local cut-offs still apply.
  if ((returnAirport !== undefined && (!code(returnAirport) || returnAirport === origin)) ||
      (multiStop !== undefined && typeof multiStop !== 'boolean') ||
      !['AE','IN'].includes(market) || !code(origin) || !code(destination) || origin === destination || !locationName(city) || !locationName(country) ||
      (originCity != null && !locationName(originCity)) || !currencies.has(currency) ||
      !Number.isInteger(adults) || adults < 1 || adults > 9 ||
      !Number.isInteger(rooms) || rooms < 1 || rooms > Math.min(4, adults) ||
      nights < 1 || nights > 366 || start < new Date(Date.now() - 43200000).toISOString().slice(0, 10) ||
      ((lat != null || lng != null) && !(Number.isFinite(lat) && Math.abs(lat) <= 90 &&
        Number.isFinite(lng) && Math.abs(lng) <= 180))) {
    const publicMessage = 'Check the airports, destination, dates, currency and party size. Use up to nine adults and four rooms.'
    throw Object.assign(new Error(publicMessage), { status: 400, publicMessage })
  }
  return { origin, destination, city, country, originCity, start, end, adults, rooms, currency, lat, lng, nights, market,
    ...(returnAirport && {returnAirport}), ...(multiStop && {multiStop}) }
}

function safeLink(url, domains) {
  try {
    const u = new URL(url)
    if (typeof url === 'string' && url.length <= 4096 &&
        ![...u.searchParams.keys()].some(k=>/^(?:api[_-]?key|(?:access|refresh|id)[_-]?token|authorization|client_secret)$/i.test(k)) &&
        u.protocol === 'https:' && !u.username && !u.password && !u.port &&
        domains.some(d => u.hostname === d || u.hostname.endsWith('.' + d))) return u.href
  } catch {}
}

function cityIds(json) {
  try {
    return Object.fromEntries(Object.entries(JSON.parse(json)).filter(([key, id]) =>
      code(key) && (typeof id === 'string' || typeof id === 'number') &&
      /^[1-9]\d{0,15}$/.test(String(id)) && Number.isSafeInteger(Number(id))))
  } catch { return {} }
}

function agodaUrl(env) {
  const url = safeLink(env.AGODA_API_URL, ['agoda.com'])
  if (url && /^https:\/\/affiliateapi\d*\.agoda\.com\/affiliateservice\/lt_v1\/?$/.test(url)) return url
}

export function providerStatus(env = process.env) {
  const skyHotels = Object.keys(cityIds(env.SKYSCANNER_HOTEL_IDS)).length > 0
  const agoda = !!agodaUrl(env) && /^\d+$/.test(env.AGODA_SITE_ID) && present(env.AGODA_API_KEY) &&
    Object.keys(cityIds(env.AGODA_CITY_IDS)).length > 0
  return [
    { id: 'google', name: 'Google', configured: present(env.SERPAPI_KEY),
      kinds: ['flight', 'hotel'], note: 'Google Flights and single-room hotel results via SerpApi.' },
    { id: 'skyscanner', name: 'Skyscanner', configured: present(env.SKYSCANNER_API_KEY),
      kinds: skyHotels ? ['flight', 'hotel'] : ['flight'], note: 'Live flight prices. Stays require mapped city IDs.' },
    { id: 'wego', name: 'Wego', configured: present(env.WEGO_ACCESS_TOKEN),
      kinds: ['flight', 'hotel'], note: 'Flight and hotel search with a Wego access token.' },
    { id: 'agoda', name: 'Agoda', configured: agoda, kinds: ['hotel'],
      note: 'Agoda Affiliate Lite nightly rates for one room, before taxes and fees.' }
  ]
}

class SupplierError extends Error {}
function requireMatch(ok) {
  if (!ok) throw new SupplierError('The provider did not confirm the requested dates, party or currency.')
}

// Share backoff across simultaneous destinations and manual refreshes.
// Credentials are never used as cache keys or copied into diagnostics.
const cooldowns = new WeakMap()
const limitMessage = 'The supplier reached its request limit. Try again later.'
async function request(ctx, url, headers = {}, body) {
  ctx.signal.throwIfAborted()
  const host = new URL(url).hostname
  if (!cooldowns.has(ctx.env)) cooldowns.set(ctx.env, new Map())
  const until = cooldowns.get(ctx.env)
  if (until.get(host) > Date.now()) throw new SupplierError(limitMessage)
  const response = await ctx.fetch(url, {
    method: body ? 'POST' : 'GET', signal: ctx.signal, redirect: 'error', cache: 'no-store',
    headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body)
  })
  if (!response.ok) {
    await response.body?.cancel()
    if ([401, 403].includes(response.status)) throw new SupplierError('The supplier declined access. Check the connection.')
    if (response.status === 429) {
      const retry = response.headers.get('retry-after')
      const now = Date.now()
      const next = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry)
      until.set(host, Math.max(until.get(host) || 0, Number.isFinite(next) && next > now ? next : now + 60000))
      throw new SupplierError(limitMessage)
    }
    throw new SupplierError('The supplier could not return prices for this search.')
  }
  return response.json()
}

function offer(title, total, note, url, image) {
  return { title, total, note, url, image }
}

async function google(ctx, kind) {
  const { origin, destination, city, country, start, end, adults, currency } = ctx.trip
  const flight = kind === 'flight'
  const params = flight
    ? { engine: 'google_flights', type: 1, travel_class: 1, departure_id: origin, arrival_id: destination,
        outbound_date: start, return_date: end }
    : { engine: 'google_hotels', q: 'Hotels in ' + city + ', ' + country, check_in_date: start, check_out_date: end }
  const query = new URLSearchParams({ ...params, adults, currency, hl: 'en', gl: ctx.trip.market.toLowerCase(), api_key: ctx.env.SERPAPI_KEY })
  const data = await request(ctx, 'https://serpapi.com/search.json?' + query)
  if (data.error) throw new SupplierError('SerpApi could not return this search.')
  const p = data.search_parameters
  requireMatch(p && (!p.engine || p.engine === params.engine) && (p.currency ?? 'USD') === currency &&
    (!p.gl || p.gl.toUpperCase() === ctx.trip.market) &&
    Number(p.adults ?? (flight ? 1 : 2)) === adults && Number(p.children ?? 0) === 0 &&
    Number(p.infants_in_seat ?? 0) === 0 && Number(p.infants_on_lap ?? 0) === 0 &&
    (flight ? p.departure_id === origin && p.arrival_id === destination &&
      p.outbound_date === start && p.return_date === end && Number(p.type ?? 1) === 1 && Number(p.travel_class ?? 1) === 1
      : p.check_in_date === start && p.check_out_date === end && p.q === params.q))
  if (!flight) {
    return (data.properties || []).map(item => {
      const inclusive = item.total_rate?.extracted_after_taxes_fees
      return offer(item.name, inclusive, 'Full stay with reported taxes and fees.', undefined,
        item.images?.[0]?.thumbnail)
    })
  }
  const web = safeLink(data.search_metadata?.google_flights_url, ['google.com'])
  const linked = web && new URL(web)
  return googleFlights(data, ctx.trip, linked && linked.pathname.startsWith('/travel/flights') &&
    linked.searchParams.has('tfs') ? web : undefined)
}

function skyDate(day) {
  const [year, month, date] = day.split('-').map(Number)
  return { year, month, day: date }
}
function leg(from, to, day) {
  return { originPlaceId: { iata: from }, destinationPlaceId: { iata: to }, date: skyDate(day) }
}

async function skyscanner(ctx, kind) {
  const { origin, destination, start, end, adults, rooms, currency } = ctx.trip
  const flight = kind === 'flight'
  const base = 'https://partners.api.skyscanner.net/apiservices/' +
    (flight ? 'v3/flights' : 'v1/hotels') + '/live/search/'
  const headers = { 'x-api-key': ctx.env.SKYSCANNER_API_KEY }
  const query = { market: ctx.trip.market, locale: 'en-GB', currency, adults }
  const body = { query }
  if (flight) {
    query.queryLegs = [leg(origin, destination, start), leg(destination, origin, end)]
    query.cabinClass = 'CABIN_CLASS_ECONOMY'
  } else {
    Object.assign(query, { rooms, entityId: String(ctx.skyId), checkinDate: skyDate(start), checkoutDate: skyDate(end) })
    body.initialPageSize = 10
  }
  let data = await request(ctx, base + 'create', headers, body)
  const token = data.sessionToken
  let results = data.content?.results || {}
  for (const delay of [800, 1700]) {
    if (!token || data.status === 'RESULT_STATUS_COMPLETE' || data.status === 'RESULT_STATUS_FAILED') break
    await ctx.pause(delay, null, { signal: ctx.signal })
    data = await request(ctx, base + 'poll/' + encodeURIComponent(token), headers,
      flight ? {} : { pagination: { offset: 0, limit: 10 } })
    requireMatch(!data.sessionToken || data.sessionToken === token)
    // Skyscanner can mark a poll as unchanged without repeating the results.
    if (data.action === 'RESULT_ACTION_REPLACED' || (!data.action && data.content?.results)) {
      results = data.content?.results || {}
    }
  }
  requireMatch(data.status !== 'RESULT_STATUS_FAILED')
  if (!flight) {
    return Object.values(results.hotelsPricingOptions || {}).filter(x => x.price?.currency === currency)
      .map(x => offer(results.hotelContent?.[x.hotelId]?.hotelName || x.roomName,
        x.price.price, ctx.trip.market === 'IN' ? 'Full stay. India display prices exclude taxes and fees.' : 'Full stay. Verify taxes and fees at checkout.',
        safeLink(x.deeplink, ['skyscanner.net', 'skyscnr.com'])))
      .filter(x => x.url)
  }
  return skyFlights(results, ctx.trip, data.status === 'RESULT_STATUS_COMPLETE',
    url => safeLink(url, ['skyscanner.net', 'skyscnr.com', 'skyscanner.com']))
}

async function wego(ctx, kind) {
  const { origin, destination, start, end, adults, rooms, currency, nights, lat, lng } = ctx.trip
  const flight = kind === 'flight'
  const base = 'https://api.wego.com/v1/' + kind + 's/'
  const headers = { authorization: 'Bearer ' + ctx.env.WEGO_ACCESS_TOKEN }
  const location = lat != null && lng != null ? { lat, lng } : { cityCode: destination }
  const params = flight ? { from: origin, to: destination, fromDate: start, toDate: end, cabin: 'economy' }
    : { ...location, checkIn: start, checkOut: end, rooms }
  Object.assign(params, { currency, adults, siteCode: ctx.trip.market })
  const created = await request(ctx, base + 'searches', headers, params)
  const sameParty = occupancy => occupancy?.adults === adults && occupancy.rooms === rooms &&
    !occupancy.children && !occupancy.childrenAges?.length
  requireMatch(present(created.searchId) && (!created.siteCode || created.siteCode === ctx.trip.market) &&
    (flight ? (!created.occupancy || (created.occupancy.adults === adults && !created.occupancy.children &&
      !created.occupancy.infants)) : sameParty(created.occupancy)))
  const endpoint = base + 'searches/' + encodeURIComponent(created.searchId) +
    '/results?' + new URLSearchParams({ currency, sort: 'price_asc', pageSize: flight ? flightLimit : 10 })
  let data, previous, settled = false
  for (const delay of [350, 800, 1800]) {
    await ctx.pause(delay, null, { signal: ctx.signal })
    data = await request(ctx, endpoint, headers)
    requireMatch(data.searchId === created.searchId)
    const count = flight ? data.metadata?.snapshotFareCount : data.metadata?.snapshotCandidateCount
    if ((!flight && data.searchComplete) || (count > 0 && count === previous &&
        (flight ? data.metadata?.snapshotTripCount > 0 : data.results?.length))) {
      settled = true
      break
    }
    previous = count
  }
  if (!data.results?.length) return []
  requireMatch(data.currencyCode === currency && (!data.metadata?.currencyCode || data.metadata.currencyCode === currency))
  if (flight) {
    // Only Wego can issue the durable dated link. Use it before a general
    // search fallback, never construct a route from a guessed city slug.
    const link = raw => safeLink(raw, ['wego.com', 'wego.co.in', 'wego.ae'])
    const optional = async url => {
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(2500)])
      try { return await request({...ctx,signal}, url, headers) }
      catch { ctx.signal.throwIfAborted() }
    }
    const search = await optional(base + 'search-link?' + new URLSearchParams(params))
    const web = link(search?.searchUrl)
    const dictionary = data.metadata?.filterOptions?.airlines
    const cards = data.results.filter(card => {
      if (!positive(card?.price?.total) || card.legs?.length !== 2) return false
      return matchesRoute(ctx.trip, wegoLegs(card.legs, dictionary))
    }).slice(0, flightLimit)
    const query = new URLSearchParams({searchId:created.searchId, currency})
    const flights = await Promise.all(cards.map(async (card, index) => {
      // Fetch detailed sellers and fares only for the first three picks.
      const id = card.tripId
      const detail = index < 3 && typeof id === 'string' && id.startsWith(created.searchId + ':') &&
        /^[A-Za-z0-9._:~=-]{1,256}$/.test(id)
        ? await optional(base + 'trips/' + encodeURIComponent(id) + '?' + query) : null
      return wegoFlights(ctx.trip, card, detail, dictionary, settled, web, link)
    }))
    return flights.flat()
  }
  const s = data.stay
  requireMatch(s?.checkIn === start && s.checkOut === end && s.nights === nights && sameParty(s.occupancy))
  return data.results.map(({ name, price, pageUrl }) => {
    if (!positive(price?.total)) return null
    const { taxAmountPerNight = 0, localTaxPerNight = 0 } = price
    if (![taxAmountPerNight, localTaxPerNight].every(x => Number.isFinite(x) && x >= 0)) return null
    return offer(name, price.total + nights * (taxAmountPerNight + localTaxPerNight),
      'Full stay including reported per-night taxes. Recheck dates at the property.',
      safeLink(pageUrl, ['wego.com', 'wego.co.in']))
  })
}

async function agoda(ctx) {
  const { start, end, adults, currency, nights } = ctx.trip
  const data = await request(ctx, agodaUrl(ctx.env),
    { authorization: ctx.env.AGODA_SITE_ID + ':' + ctx.env.AGODA_API_KEY }, {
      criteria: {
        cityId: Number(ctx.agodaId), checkInDate: start, checkOutDate: end,
        additional: { currency, language: 'en-us', maxResult: 10, sortBy: 'PriceAsc',
          occupancy: { numberOfAdult: adults, numberOfChildren: 0 } }
      }
    })
  if (data.error) throw new SupplierError('Agoda could not return this search.')
  return (data.results || []).map(row => {
    const url = safeLink(row.landingURL, ['agoda.com'])
    if (!url || !positive(row.dailyRate) || row.currency !== currency) return null
    const p = Object.fromEntries(Array.from(new URL(url).searchParams, ([key, value]) => [key.toLowerCase(), value]))
    if (p.checkin !== start || p.checkout !== end || p.currency !== currency || Number(p.numberofadults) !== adults ||
        Number(p.rooms) !== 1 || Number(p.numberofchildren) !== 0 || p.hid !== String(row.hotelId)) return null
    // Affiliate Lite supplies a tax-exclusive daily rate. Never label
    // this derived subtotal as a confirmed checkout price.
    return offer(row.hotelName, row.dailyRate * nights,
      'Subtotal from ' + currency + ' ' + row.dailyRate + ' per night × ' + nights +
      '. Excludes taxes and fees. Confirm the final stay price on Agoda.', url, row.imageURL)
  })
}

const adapters = { google, skyscanner, wego, agoda }

const byPrice = (a, b) => Number(!!a.partial) - Number(!!b.partial) || a.total - b.total

// Preserve the cheapest comparable option from each named seller before
// filling the remaining space with other fares. An incomplete schedule must
// never displace a complete one. No supplier identifiers enter the payload.
function flightSelection(rows) {
  const selected = []
  for (const partial of [false, true]) {
    const sellers = new Set(), others = []
    for (const row of rows) {
      if (!!row.partial !== partial) continue
      const name = row.seller?.toLowerCase()
      if (name && !sellers.has(name)) {
        sellers.add(name)
        selected.push(row)
        if (selected.length === flightLimit) break
      } else if (others.length < flightLimit) others.push(row)
    }
    selected.push(...others.slice(0, flightLimit - selected.length))
    if (selected.length === flightLimit) break
  }
  return selected.sort(byPrice)
}

async function runSource(ctx, source, kind, links) {
  const { name, id, configured } = source
  const result = (status, note, quotes = []) => ({ source: { id, name, kind, status, note }, quotes })
  if (kind === 'flight' && ctx.trip.returnAirport && ctx.trip.returnAirport !== ctx.trip.destination) {
    return result('unavailable', 'This provider search requires a return from the same airport.')
  }
  if (kind === 'hotel' && ctx.trip.multiStop) {
    return result('unavailable', 'Price each stay separately on a multi-stop trip.')
  }
  if (!configured) return result('unconfigured', 'No provider connection. Open the supplier search to check prices.')
  if (kind === 'hotel') {
    if (['agoda', 'google'].includes(id) && ctx.trip.rooms !== 1) {
      return result('unavailable', 'The connection supports one room only.')
    }
    if ((id === 'skyscanner' && !ctx.skyId) || (id === 'agoda' && !ctx.agodaId)) {
      return result('unavailable', 'No provider city ID for this destination.')
    }
  }
  try {
    const offers = await adapters[id](ctx, kind)
    const checkedAt = new Date().toISOString()
    const fallback = links.find(link => link.id === id && link.kind === kind)?.url
    const { currency, adults, rooms, nights, origin, destination, start, end } = ctx.trip
    const round = 10 ** new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
    const seen = new Set()
    const sorted = offers.filter(x => positive(x?.total) && label(x.title) && (x.url || fallback))
      .sort(byPrice)
    const distinct = sorted.filter(item => {
      const identity = kind === 'flight' ? JSON.stringify([item.legs, item.seller, item.total]) : item.title
      if (seen.has(identity)) return false
      seen.add(identity)
      return true
    })
    const quotes = []
    for (const item of kind === 'flight' ? flightSelection(distinct) : distinct.slice(0,3)) {
      const total = Math.round(item.total * round) / round
      if (total <= 0) continue
      const photo = kind === 'hotel' && registerHotelPhoto(id, item.image)
      quotes.push({
        id: destination + '-' + id + '-' + kind + '-' + quotes.length, provider: name, kind, title: item.title, total,
        origin, destination, start, end, market:ctx.trip.market, sourceType: 'supplier',
        ...(photo && { photo }),
        ...(kind === 'flight' && { airlines:item.airlines, legs:item.legs, linkType:item.linkType,
          partial:item.partial, ...(item.seller && {seller:item.seller}), ...(item.perAdult && {perAdult:item.perAdult}) }),
        currency, adults, ...(kind === 'hotel' && { rooms, nights }), url: item.url || fallback,
        checkedAt, note: item.note, subtotal: id === 'agoda' || (kind === 'hotel' && id === 'skyscanner')
      })
    }
    if (!quotes.length) return result('empty', 'No matching prices returned in this search window.')
    return result('ok', 'Snapshot only. Recheck dates, occupancy and final fees with the supplier.', quotes)
  } catch (err) {
    // In particular, SerpApi requires its key in the URL. Do not propagate
    // a URL, a response body or the underlying network error to the caller.
    const message = ctx.signal.aborted ? 'Search interrupted or timed out.' :
      err instanceof SupplierError ? err.message : 'The supplier could not be reached or returned unreadable prices.'
    return result('error', message)
  }
}

export async function comparePrices(input, signal, { env = process.env, fetch = globalThis.fetch, pause = wait } = {}) {
  const trip = validatePriceTrip(input)
  const timeout = AbortSignal.timeout(15000)
  const ctx = { trip, env, fetch, pause, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    skyId: cityIds(env.SKYSCANNER_HOTEL_IDS)[trip.destination], agodaId: cityIds(env.AGODA_CITY_IDS)[trip.destination] }
  const links = providerLinks(trip)
  const outcomes = await Promise.all(providerStatus(env).flatMap(source =>
    source.kinds.map(kind => runSource(ctx, source, kind, links))))
  signal?.throwIfAborted()
  return { quotes: outcomes.flatMap(x => x.quotes).sort((a, b) => a.kind.localeCompare(b.kind) || byPrice(a,b)),
    sources: outcomes.map(x => x.source), links }
}
