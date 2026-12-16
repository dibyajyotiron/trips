// Server only. Each call prices one validated destination and date pair.
// No background lookups, arbitrary URLs or client keys.
import { setTimeout as wait } from 'node:timers/promises'
import { googleChoices, googleFlights, googlePair, googleSellers,
  skyFlights, wegoFlights, wegoLegs, wegoPrice, flightRoute, matchesRoute } from './flight-adapters.mjs'
import { providerLinks } from './provider-links.mjs'
import { originMarket, validMarket, skyMarket, skyHost, wegoHost } from './markets.mjs'
import { registerHotelPhoto } from './media.mjs'

const currencies = new Set(Intl.supportedValuesOf('currency'))
// One Wego results page. Increasing the card count does not increase the
// number of polls, search creations, or paid itinerary-detail requests.
const flightLimit = 50
// A single user-selected itinerary search can return many sellers per
// schedule. Keep grid and planner responses small and bound large payloads.
const explorerLimit = 1000
const code = x => typeof x === 'string' && /^[A-Z]{3}$/.test(x)
const date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x
const label = x => typeof x === 'string' && x.trim() && x.length <= 100 && !/[\u0000-\u001f\u007f]/.test(x)
const locationName = x => label(x) && /\p{L}/u.test(x) &&
  !/[<>\u202a-\u202e\u2066-\u2069]|https?:|www\.|[a-z]+:\/\//i.test(x)
const positive = x => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= Number.MAX_SAFE_INTEGER / 100
const present = x => typeof x === 'string' && x.trim().length > 0

function validateTrip(input, flightOnly) {
  const { origin, destination, city, country, originCity, start, end, adults, rooms, currency, lat, lng, market = originMarket(origin),
    returnAirport, multiStop, nearOrigin = false, nearDestination = false, tripType = 'return', secondOrigin, secondDestination, scan = false } = input || {}
  const oneWay = tripType === 'oneway', multi = tripType === 'multi'
  const nights = !oneWay && date(start) && date(end) ? (Date.parse(end) - Date.parse(start)) / 86400000 : 0
  // Allow same-day departures anywhere on Earth. Supplier local cut-offs still apply.
  if ((!flightOnly && tripType !== 'return') || !['return','oneway','multi'].includes(tripType) ||
      (multi ? !code(secondOrigin) || !code(secondDestination) || secondOrigin === secondDestination :
        secondOrigin !== undefined || secondDestination !== undefined) ||
      (flightOnly && (typeof nearOrigin !== 'boolean' || typeof nearDestination !== 'boolean' ||
        (multi && (nearOrigin || nearDestination)))) ||
      typeof scan !== 'boolean' || (returnAirport !== undefined && (!code(returnAirport) || returnAirport === origin ||
        (flightOnly && returnAirport !== destination))) ||
      (multiStop !== undefined && typeof multiStop !== 'boolean') ||
      !validMarket(market) || !code(origin) || !code(destination) || origin === destination ||
      ((!flightOnly || city != null) && !locationName(city)) || ((!flightOnly || country != null) && !locationName(country)) ||
      (originCity != null && !locationName(originCity)) || !currencies.has(currency) ||
      !Number.isInteger(adults) || adults < 1 || adults > 9 ||
      (!flightOnly && (!Number.isInteger(rooms) || rooms < 1 || rooms > Math.min(4, adults))) ||
      !date(start) || (oneWay ? end != null : !date(end) || nights < (multi ? 0 : 1) || nights > 366) ||
      start < new Date(Date.now() - 43200000).toISOString().slice(0, 10) ||
      ((lat != null || lng != null) && !(Number.isFinite(lat) && Math.abs(lat) <= 90 &&
        Number.isFinite(lng) && Math.abs(lng) <= 180))) {
    const publicMessage = flightOnly ? 'Check the airports, flight dates, market, currency and number of adults (1–9).' :
      'Check the airports, destination, dates, currency and party size. Use up to nine adults and four rooms.'
    throw Object.assign(new Error(publicMessage), { status: 400, publicMessage })
  }
  if (flightOnly) return { origin, destination, start, ...(!oneWay && {end}), adults, currency, market, tripType, scan,
    ...(nearOrigin && {nearOrigin}), ...(nearDestination && {nearDestination}), ...(multi && {secondOrigin,secondDestination}) }
  return { origin, destination, city, country, originCity, start, end, adults, rooms, currency, lat, lng, nights, market,
    ...(returnAirport && {returnAirport}), ...(multiStop && {multiStop}) }
}

export const validatePriceTrip = input => validateTrip(input,false)
export const validateFlightTrip = input => validateTrip(input,true)

function safeLink(url, domains) {
  try {
    const u = new URL(url)
    if (typeof url === 'string' && url.length <= 4096 &&
        ![...u.searchParams.keys()].some(k=>/^(?:api[_-]?key|(?:access|refresh|id|booking|departure)[_-]?token|authorization|client_secret)$/i.test(k)) &&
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
const wegoCreate = 'https://api.wego.com/v1/flights/searches'
const maxWait = 86400000

// Wego meters the user and the create operation over several windows.
// A successful final create can still read its own results. Hold only
// subsequent creates until every exhausted window has reset.
function wegoMeter(headers) {
  const entries = name => (headers?.get(name) || '').split(',').flatMap(entry => {
    const [id,...fields] = entry.trim().split(/\s*;\s*/)
    const key = /^"(user|createFlightSearch(?:-hour|-day)?)"$/.exec(id)?.[1]
    if (!key) return []
    const numbers = {}
    for (const field of fields) {
      const pair = /^([rtw])=(\d{1,10})$/.exec(field)
      if (pair) numbers[pair[1]] = Number(pair[2])
    }
    return [[key,numbers]]
  })
  const policy = new Map(entries('ratelimit-policy'))
  let delay
  for (const [name,{r,t}] of entries('ratelimit')) {
    if (r === 0) {
      const seconds = t ?? policy.get(name)?.w
      if (seconds != null) delay = Math.max(delay || 0,Math.max(1,seconds)*1000)
    } else if (r > 0 && name === 'createFlightSearch') delay ??= 0
  }
  return delay == null ? undefined : Math.min(delay,maxWait)
}

async function request(ctx, url, headers = {}, body) {
  ctx.signal.throwIfAborted()
  const host = new URL(url).hostname
  if (!cooldowns.has(ctx.env)) cooldowns.set(ctx.env, new Map())
  const until = cooldowns.get(ctx.env)
  const create = url === wegoCreate && !!body
  if (until.get(host) > Date.now() || (create && until.get(wegoCreate) > Date.now())) throw new SupplierError(limitMessage)
  const response = await ctx.fetch(url, {
    method: body ? 'POST' : 'GET', signal: ctx.signal, redirect: 'error', cache: 'no-store',
    headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }), ...headers },
    body: body && JSON.stringify(body)
  })
  const meter = create && (response.ok || response.status === 429) ? wegoMeter(response.headers) : undefined
  if (meter != null) {
    ctx.hasWegoMeter = true
    if (meter) until.set(wegoCreate,Math.max(until.get(wegoCreate) || 0,Date.now()+meter))
  }
  if (!response.ok) {
    await response.body?.cancel()
    if ([401, 403].includes(response.status)) throw new SupplierError('The supplier declined access. Check the connection.')
    if (response.status === 429) {
      const retry = response.headers.get('retry-after')
      const now = Date.now()
      const next = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry)
      const reset = Number.isFinite(next) && next > now ? next : now + (meter || 60000)
      until.set(host, Math.max(until.get(host) || 0, reset))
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
  const oneWay = ctx.trip.tripType === 'oneway', multi = ctx.trip.tripType === 'multi'
  const legs = flightRoute(ctx.trip).map(({from,to,date}) => ({departure_id:from,arrival_id:to,date}))
  const params = flight
    ? { engine:'google_flights', type:multi ? 3 : oneWay ? 2 : 1, travel_class:1,
        ...(multi ? {multi_city_json:JSON.stringify(legs)} : {departure_id:origin, arrival_id:destination,
          outbound_date:start, ...(!oneWay && {return_date:end})}) }
    : { engine: 'google_hotels', q: 'Hotels in ' + city + ', ' + country, check_in_date: start, check_out_date: end }
  async function lookup(selection = {}) {
    const query = new URLSearchParams({ ...params, adults, currency, hl:'en', gl:ctx.trip.market.toLowerCase(),
      ...(ctx.flightOnly && {sort_by:2}), ...(ctx.deep && !selection.booking_token && {show_hidden:true}),
      ...selection, api_key:ctx.env.SERPAPI_KEY })
    const data = await request(ctx, 'https://serpapi.com/search.json?' + query)
    if (data.error) throw new SupplierError('SerpApi could not return this search.')
    const p = data.search_parameters
    const routeMatches = () => {
      if (!multi) return p.departure_id === origin && p.arrival_id === destination &&
        p.outbound_date === start && (oneWay ? p.return_date == null : p.return_date === end)
      const actual = typeof p.multi_city_json === 'string' ? JSON.parse(p.multi_city_json) : p.multi_city_json
      return Array.isArray(actual) && actual.length === legs.length &&
        legs.every((leg,i) => Object.keys(leg).every(k => actual[i]?.[k] === leg[k]))
    }
    requireMatch(p && (!p.engine || p.engine === params.engine) && (p.currency ?? 'USD') === currency &&
      (!p.gl || p.gl.toUpperCase() === ctx.trip.market) &&
      Number(p.adults ?? (flight ? 1 : 2)) === adults && Number(p.children ?? 0) === 0 &&
      Number(p.infants_in_seat ?? 0) === 0 && Number(p.infants_on_lap ?? 0) === 0 &&
      (flight ? routeMatches() && Number(p.type ?? 1) === params.type && Number(p.travel_class ?? 1) === 1
        : p.check_in_date === start && p.check_out_date === end && p.q === params.q))
    return data
  }
  const data = await lookup()
  if (!flight) {
    return (data.properties || []).map(item => {
      const inclusive = item.total_rate?.extracted_after_taxes_fees
      return offer(item.name, inclusive, 'Full stay with reported taxes and fees.', undefined,
        item.images?.[0]?.thumbnail)
    })
  }
  const web = safeLink(data.search_metadata?.google_flights_url, ['google.com'])
  const linked = web && new URL(web)
  const choices = googleChoices(data, ctx.trip)
  const previews = googleFlights(choices, ctx.trip, linked && linked.pathname.startsWith('/travel/flights') &&
    linked.searchParams.has('tfs') ? web : undefined)
  // Select only one outbound for follow-ups, but preserve every other
  // itinerary already priced by those same requests.
  const out = choices.find(choice => choice.token)
  if (!ctx.flightOnly || !out || (ctx.trip.scan && oneWay)) return previews
  const others = previews.filter((_,i) => choices[i] !== out)
  let paired = []
  try {
    const returns = oneWay ? null : await lookup({departure_token:out.token})
    const options = returns ? googleChoices(returns,ctx.trip,true) : []
    if (returns && returns.search_parameters.departure_token === out.token) {
      paired = options.map(option => googlePair(ctx.trip,out,option))
    }
    const back = options.find(choice => choice.token)
    if (ctx.trip.scan || (!oneWay && !back)) return paired.length ? [...paired,...others] : previews
    const booking = await lookup({booking_token:oneWay ? out.token : back.token})
    const sellers = googleSellers(booking, ctx.trip, out, back)
    if (sellers?.length) return [...sellers, ...paired.filter((_,i) => options[i] !== back), ...others]
    // A mismatched selected flight must not be presented as the confirmed
    // pair. It cannot invalidate a different pair with its own matching echo.
    if (!sellers) paired = paired.filter((_,i) => options[i] !== back)
  } catch {
    // The previous response can still identify complete ticket prices if a
    // subsequent seller lookup times out or is rate limited.
  }
  return paired.length ? [...paired,...others] : previews
}

function skyDate(day) {
  const [year, month, date] = day.split('-').map(Number)
  return { year, month, day: date }
}
function leg(from, to, day) {
  return { originPlaceId: { iata: from }, destinationPlaceId: { iata: to }, date: skyDate(day) }
}

async function skyscanner(ctx, kind) {
  const { start, end, adults, rooms, currency } = ctx.trip
  const flight = kind === 'flight'
  const base = 'https://partners.api.skyscanner.net/apiservices/' +
    (flight ? 'v3/flights' : 'v1/hotels') + '/live/search/'
  const headers = { 'x-api-key': ctx.env.SKYSCANNER_API_KEY }
  const query = { market: skyMarket(ctx.trip.market), locale: 'en-GB', currency, adults }
  const body = { query }
  if (flight) {
    query.queryLegs = flightRoute(ctx.trip).map(l => leg(l.from,l.to,l.date))
    query.cabinClass = 'CABIN_CLASS_ECONOMY'
    if (ctx.trip.nearOrigin) query.nearbyAirports = true
  } else {
    Object.assign(query, { rooms, entityId: String(ctx.skyId), checkinDate: skyDate(start), checkoutDate: skyDate(end) })
    body.initialPageSize = 10
  }
  let data = await request(ctx, base + 'create', headers, body)
  const token = data.sessionToken
  let results = data.content?.results || {}
  for (const delay of ctx.deep ? [800, 1300, 1800, 2300] : [800, 1700]) {
    if (!token || data.status === 'RESULT_STATUS_COMPLETE' || data.status === 'RESULT_STATUS_FAILED') break
    try {
      await ctx.pause(delay, null, { signal: ctx.signal })
      data = await request(ctx, base + 'poll/' + encodeURIComponent(token), headers,
        flight ? {} : { pagination: { offset: 0, limit: 10 } })
    } catch (err) {
      // An interrupted poll is not a replacement snapshot. Existing rows
      // remain previews, excluded from price ranking and cheapest dates.
      if (!flight || !Object.keys(results.itineraries || {}).length) throw err
      break
    }
    requireMatch(!data.sessionToken || data.sessionToken === token)
    // Skyscanner can mark a poll as unchanged without repeating the results.
    if (data.action === 'RESULT_ACTION_REPLACED' ||
        (!data.action && data.content?.results && (!flight || !results.itineraries || data.content.results.itineraries))) {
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
    url => safeLink(url, ['skyscanner.net', 'skyscnr.com', 'skyscanner.com', skyHost(ctx.trip.market)]))
}

async function wego(ctx, kind) {
  const { origin, destination, start, end, adults, rooms, currency, nights, lat, lng } = ctx.trip
  const flight = kind === 'flight'
  const base = 'https://api.wego.com/v1/' + kind + 's/'
  const headers = { authorization: 'Bearer ' + ctx.env.WEGO_ACCESS_TOKEN }
  const location = lat != null && lng != null ? { lat, lng } : { cityCode: destination }
  const params = flight ? { from: origin, to: destination, fromDate: start, ...(end && {toDate:end}), cabin: 'economy' }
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
  let data, previous, settled = false, interrupted = false
  for (const delay of ctx.deep ? [350, 800, 1500, 2000] : [350, 800, 1800]) {
    try {
      await ctx.pause(delay, null, { signal: ctx.signal })
      data = await request(ctx, endpoint, headers)
    } catch (err) {
      if (!flight || !data?.results?.length) throw err
      interrupted = true
      break
    }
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
    const link = raw => safeLink(raw, ['wego.com', 'wego.co.in', 'wego.ae', wegoHost(ctx.trip.market)])
    const optional = async url => {
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(2500)])
      try { return await request({...ctx,signal}, url, headers) }
      // Keep earlier valid fares if a later optional request times out.
      // The caller still propagates cancellation before returning anything.
      catch { return undefined }
    }
    const dictionary = data.metadata?.filterOptions?.airlines
    const cards = data.results.filter(card => {
      if (!wegoPrice(card?.price,ctx.trip)) return false
      return matchesRoute(ctx.trip, wegoLegs(card.legs, dictionary))
    }).sort((a,b) => a.price.total-b.price.total).slice(0, flightLimit)
    if (!cards.length) return []
    if (interrupted) return cards.flatMap(card => wegoFlights(ctx.trip, card, null, dictionary, false))
    const query = new URLSearchParams({searchId:created.searchId, currency,view:'detail'})
    const search = !ctx.trip.scan && optional(base + 'search-link?' + new URLSearchParams(params))
    // Wego trip IDs are opaque. Reuse the original search, deduplicate IDs
    // and fetch every seller on each selected trip in small parallel batches.
    const ids = [...new Set(cards.map(card => card.tripId).filter(id => typeof id === 'string' &&
      /^[A-Za-z0-9._:~=-]{1,512}$/.test(id) && id !== '.' && id !== '..'))].slice(0, ctx.trip.scan ? 1 : ctx.deep ? 12 : 3)
    const details = new Map()
    for (let offset = 0; offset < ids.length && !ctx.signal.aborted; offset += 4) {
      await Promise.all(ids.slice(offset,offset+4).map(async id => {
        details.set(id, await optional(base + 'trips/' + encodeURIComponent(id) + '?' + query))
      }))
    }
    const web = link((await search)?.searchUrl)
    return cards.flatMap(card => wegoFlights(ctx.trip, card, details.get(card.tripId), dictionary, settled, web, link))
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

// Preserve the cheapest comparable option from each named seller and each
// schedule before filling the remaining space with other fares. An incomplete
// schedule must never displace a complete one.
function flightSelection(rows, limit) {
  if (rows.length <= limit) return rows
  const selected = new Set()
  const priorities = [row => row.seller?.toLowerCase(), row => JSON.stringify(row.legs), row => row]
  for (const partial of [false, true]) {
    for (const keyOf of priorities) {
      const seen = new Set()
      for (const row of rows) {
        if (!!row.partial !== partial) continue
        const key = keyOf(row)
        if (!key || seen.has(key)) continue
        seen.add(key)
        selected.add(row)
        if (selected.size === limit) return [...selected].sort(byPrice)
      }
    }
  }
  return [...selected].sort(byPrice)
}

async function runSource(ctx, source, kind, links) {
  const { name, id, configured } = source
  const result = (status, note, quotes = []) => ({ source: { id, name, kind, status, note }, quotes })
  if (id === 'skyscanner' && kind === 'flight' && configured && ctx.trip.adults>8)
    return result('unavailable', 'Skyscanner supports up to eight adults.')
  if (id === 'wego' && ctx.trip.tripType === 'multi') {
    return result('unavailable', 'Wego supports one-way and return searches. Check multi-city flights on its site.')
  }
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
      const identity = kind === 'flight' ? JSON.stringify([item.legs, item.seller?.toLowerCase(),
        item.fareLabel?.toLowerCase(), item.baggage, Math.round(item.total*round)]) : item.title
      if (seen.has(identity)) return false
      seen.add(identity)
      return true
    })
    const quotes = []
    for (const item of kind === 'flight' ? flightSelection(distinct,ctx.deep ? explorerLimit : flightLimit) : distinct.slice(0,3)) {
      const total = Math.round(item.total * round) / round
      if (total <= 0) continue
      const photo = kind === 'hotel' && registerHotelPhoto(id, item.image)
      quotes.push({
        id: destination + '-' + id + '-' + kind + '-' + quotes.length, provider: name, kind, title: item.title, total,
        origin, destination, start, ...(end && {end}), market:ctx.trip.market, sourceType: 'supplier',
        ...(ctx.flightOnly && {tripType:ctx.trip.tripType}),
        ...(ctx.trip.tripType === 'oneway' && {oneWay:true}),
        ...(ctx.trip.tripType === 'multi' && {secondOrigin:ctx.trip.secondOrigin, secondDestination:ctx.trip.secondDestination}),
        ...(photo && { photo }),
        ...(kind === 'flight' && { airlines:item.airlines, legs:item.legs, linkType:item.linkType,
          partial:item.partial, ...(item.seller && {seller:item.seller}), ...(item.perAdult && {perAdult:item.perAdult}),
          ...(item.fareLabel && {fareLabel:item.fareLabel}), ...(item.baggage && {baggage:item.baggage}),
          ...(id==='skyscanner' && ctx.trip.nearOrigin &&
            (item.legs[0].from!==origin || (item.legs.length===2 && item.legs[1].to!==origin)) && {nearOrigin:true}) }),
        currency, adults, ...(kind === 'hotel' && { rooms, nights }), url: item.url || fallback,
        checkedAt, note: item.note, subtotal: id === 'agoda' || (kind === 'hotel' && id === 'skyscanner')
      })
    }
    if (!quotes.length) return result('empty', 'No matching prices returned in this search window.')
    if (kind === 'flight' && quotes.every(q => q.partial)) return result('ok',
      'Previews only. The provider did not confirm a complete itinerary and price.', quotes)
    if (kind === 'flight' && quotes.length < distinct.length) return result('ok',
      'Showing ' + quotes.length + ' of ' + distinct.length + ' matching fares. Confirm final fees with the seller.', quotes)
    return result('ok', 'Snapshot only. Recheck dates, occupancy and final fees with the supplier.', quotes)
  } catch (err) {
    // In particular, SerpApi requires its key in the URL. Do not propagate
    // a URL, a response body or the underlying network error to the caller.
    const message = ctx.signal.aborted ? 'Search interrupted or timed out.' :
      err instanceof SupplierError ? err.message : 'The supplier could not be reached or returned unreadable prices.'
    return result('error', message)
  }
}

async function compare(input, signal, { env = process.env, fetch = globalThis.fetch, pause = wait } = {}, flightOnly) {
  const trip = flightOnly ? validateFlightTrip(input) : validatePriceTrip(input)
  const timeout = AbortSignal.timeout(15000)
  const ctx = { trip, env, fetch, pause, flightOnly, deep:flightOnly && !trip.scan, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    skyId: cityIds(env.SKYSCANNER_HOTEL_IDS)[trip.destination], agodaId: cityIds(env.AGODA_CITY_IDS)[trip.destination] }
  const include = kind => !flightOnly || kind === 'flight'
  const links = providerLinks(trip).filter(link => include(link.kind))
  const outcomes = await Promise.all(providerStatus(env).flatMap(source =>
    source.kinds.filter(include).map(kind => runSource(ctx, source, kind, links))))
  signal?.throwIfAborted()
  const cooldown = cooldowns.get(env)
  const next = Math.max(cooldown?.get(wegoCreate) || 0,cooldown?.get('api.wego.com') || 0)
  const waitMs = Math.min(maxWait,Math.max(0,Math.ceil((next-Date.now())/1000)*1000))
  const report = flightOnly && trip.tripType !== 'multi' && present(env.WEGO_ACCESS_TOKEN) && (ctx.hasWegoMeter || waitMs > 0)
  return { quotes: outcomes.flatMap(x => x.quotes).sort((a, b) => a.kind.localeCompare(b.kind) || byPrice(a,b)),
    sources: outcomes.map(x => x.source), links, ...(report && {wegoWaitMs:waitMs}) }
}

export const comparePrices = (input, signal, options) => compare(input,signal,options,false)
export const getFlightPrices = (input, signal, options) => compare(input,signal,options,true)
