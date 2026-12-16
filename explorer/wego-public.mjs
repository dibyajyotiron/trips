// Server-only client for Wego's public MCP flight search.
// https://agents.wego.com/mcp/ · no sign-in, cookies or partner keys.
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { enrichLeg, fareBags } from './flight-details.mjs'
import { flightRoute } from './flight-adapters.mjs'
import { wegoHost } from './markets.mjs'
import { validateFlightTrip } from './providers.mjs'

const endpoint = 'https://mcp.wego.com/public-app/v1/mcp'
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('base64url').slice(0,24)
const label = text => typeof text === 'string' && text.length <= 90 &&
  !/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|https?:|www\./i.test(text) ? text.trim() : ''
const code = value => typeof value === 'string' && /^[a-zA-Z0-9._+-]{1,120}$/.test(value)
const list = value => Array.isArray(value) ? value : []
const clock = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
const failure = (note, status = 'error') => ({quotes:[], status, note})
const cursors = new Map(), paused = new WeakMap()

// Never accept a search ID, page or supplier code from the client. Store only
// an opaque ID, trip fingerprint and the returned public seller dictionary.
function issue(search, page, seller) {
  if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value)
  const key = randomBytes(24).toString('base64url')
  cursors.set(key, {search, page, seller})
  setTimeout(() => cursors.delete(key), Math.max(0, search.until-Date.now())).unref()
  return key
}

// The server returns one SSE event. Ignore free text and _meta and only
// process structured flight data. Bound decoded bytes independently of HTTP
// compression or the presence of a Content-Length header.
async function readResult(response) {
  const buffers = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 1024*1024) throw Error()
    buffers.push(chunk)
  }
  const body = Buffer.concat(buffers).toString('utf8')
  const data = body.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5))
  const rpc = JSON.parse(data.length ? data.join('\n') : body)
  if (rpc?.jsonrpc !== '2.0' || rpc.id !== 1 || rpc.error || rpc.result?.isError ||
      !rpc.result?.structuredContent) throw Error()
  return rpc.result.structuredContent
}

async function request(fetchImpl, signal, args) {
  signal.throwIfAborted()
  if (paused.get(fetchImpl) > Date.now()) throw Error()
  const response = await fetchImpl(endpoint, {
    method:'POST', redirect:'error', cache:'no-store', credentials:'omit',
    signal:AbortSignal.any([signal, AbortSignal.timeout(16000)]),
    headers:{'content-type':'application/json', accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call',
      params:{name:'flights_search', arguments:args}})
  })
  if (!response.ok) {
    if (response.status === 429) {
      const retry = response.headers.get('retry-after') || ''
      const until = /^\d+$/.test(retry) ? Date.now()+1000*Number(retry) : Date.parse(retry)
      paused.set(fetchImpl, Number.isFinite(until) && until > Date.now() ? until : Date.now()+60000)
    }
    await response.body?.cancel()
    throw Error()
  }
  const result = await readResult(response)
  signal.throwIfAborted()
  return result
}

function safeURL(raw, trip, handoff = false) {
  if (typeof raw !== 'string' || raw.length > 4096 || /[\x00-\x20\\]/.test(raw)) return
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash ||
        [...u.searchParams.keys()].some(k => /token|password|api[_-]?key|authorization|secret|^redirect|return_url/i.test(k))) return
    for (const [key, expected] of Object.entries({currency:trip.currency, wego_currency:trip.currency, site_code:trip.market})) {
      if (u.searchParams.getAll(key).some(v => v !== expected)) return
    }
    if (handoff && u.hostname === 'handoff.wego.com' && u.pathname === '/flights/continue') return u
    if ([wegoHost(trip.market),'www.wego.com'].includes(u.hostname) && u.pathname.startsWith('/flights/searches/')) return u
  } catch {}
}

function validateSearch(data, trip, id, page) {
  const s = data?.search, p = s?.passengers
  if (!code(s?.id) || s.id !== id || s.siteCode !== trip.market || p?.adults !== trip.adults ||
      p.children !== 0 || p.infants !== 0) throw Error()
  if (data.status === 'created' && page === 0) return
  const expected = flightRoute(trip)
  if (!['complete','incomplete'].includes(data.status) ||
      data.metadata?.page !== page || !Array.isArray(data.trips) || data.trips.length > 50 ||
      list(s.legs).length !== expected.length || !expected.every(({from,to,date},i) => {
        const l = s.legs[i]
        return l?.date === date && (l.departureAirportCode || l.departureCityCode) === from &&
          (l.arrivalAirportCode || l.arrivalCityCode) === to
      })) throw Error()
  const url = safeURL(s.resultUrl, trip)
  if (s.resultUrl && !url) throw Error()
  return url
}

function designator(value, code) {
  const n = Number.isInteger(value) ? String(value) : label(value)
  if (/^(?:[A-Z][A-Z0-9]|[0-9][A-Z]) ?[0-9]{1,5}[A-Z]?$/.test(n)) return n
  return typeof code==='string' && /^[A-Z0-9]{2}$/.test(code) && /^\d{1,5}[A-Z]?$/.test(n) ? code+' '+n : ''
}

function leg(item, expected) {
  const {from,to,date} = expected
  const {departureAirportCode, arrivalAirportCode, departureTime, arrivalTime, durationMinutes:minutes,
    stopsCount:stops, dayOffset, airlineName, airlineCode, stopoverAirports} = item || {}
  const carrier = label(airlineName) || label(airlineCode)
  // A city search for DXB can include XNB bus transfers. Match actual airports.
  if (!carrier || departureAirportCode !== from || arrivalAirportCode !== to ||
      !clock(departureTime) || !clock(arrivalTime) || !Number.isInteger(dayOffset) || dayOffset < -1 || dayOffset > 7 ||
      !Number.isSafeInteger(minutes) || minutes <= 0 || !Number.isInteger(stops) || stops < 0 || stops > 10) return
  const via = list(stopoverAirports).filter(s => typeof s === 'string' && /^[A-Z]{3}$/.test(s))
  const arrive = new Date(Date.parse(date)+dayOffset*86400000).toISOString().slice(0,10)
  const departure = date+'T'+departureTime, arrival = arrive+'T'+arrivalTime
  const number = designator(item.flightNumber || item.designatorCode,airlineCode)
  const parts = list(item.segments).slice(0,12).map(s=>({
    from:s?.departureAirportCode,to:s?.arrivalAirportCode,departure:s?.departureDateTime,arrival:s?.arrivalDateTime,
    minutes:s?.durationMinutes,carrierCode:s?.airlineCode,airline:s?.airlineName,aircraft:s?.aircraft,
    flightNumber:designator(s?.designatorCode || s?.flightNumber,s?.airlineCode),
    departureTerminal:s?.departureTerminal,arrivalTerminal:s?.arrivalTerminal
  }))
  if (!parts.length && !stops && (number || item.aircraft)) parts.push({from,to,departure,arrival,minutes,
    carrierCode:airlineCode,airline:carrier,flightNumber:number,aircraft:item.aircraft})
  const connections = stops===1 ? [{airport:via[0],minutes:item.layoverMinutes ?? item.stopoverDurationMinutes}] : []
  const details = enrichLeg({from,to,departure,arrival,minutes,stops,
    ...(via.length && via.length === stops && {via}), airlines:[carrier], flightNumbers:!stops && number ? [number] : []},
    parts,{code:airlineCode,connections})
  if (details.segments?.every(s=>s.flightNumber))
    details.flightNumbers = details.segments.map(s=>s.flightNumber)
  return details
}

function sellerFor(link, sellers) {
  if (!link) return
  const integration = link.searchParams.get('integration_code')?.toLowerCase()
  if (link.searchParams.get('placement_type') === 'integrated_booking' && !integration) return 'Wego'
  if (!code(integration)) return
  // Some Wego handoffs use the plain integration domain for a site code
  // that includes a market suffix. Do not guess between ambiguous sites.
  const matches = sellers.filter(s => {
    const key = s.code.toLowerCase()
    return key === integration || key.startsWith(integration+'-')
  })
  return matches.length === 1 ? matches[0].name : undefined
}

function prices(data, trip, search, url, selected) {
  const {origin,destination,start,end,tripType,market,currency,adults} = trip
  const expected = flightRoute(trip), checkedAt = new Date().toISOString()
  const confirmedSeller = selected && url?.searchParams.get('provider_codes') === selected.code
  const round = 10 ** new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits
  return data.trips.flatMap(row => {
    const perAdult = row?.pricePerPerson
    if (!Number.isFinite(perAdult) || perAdult <= 0 || perAdult > Number.MAX_SAFE_INTEGER/(adults*round) ||
        (row.currencyCode || row.currencySymbol) !== currency ||
        list(row.legs).length !== expected.length) return []
    const legs = row.legs.map((l,i) => leg(l, expected[i]))
    if (!legs.every(Boolean)) return []
    const link = safeURL(row.handoffUrl,trip,true)
    if (link && link.searchParams.getAll('search_id').some(id => id !== search.id)) return []
    if (!link && !url) return []
    const seller = sellerFor(link,search.sites) || (confirmedSeller ? selected.name : undefined)
    if (selected && seller !== selected.name) return []
    const airlines = [...new Set(legs.flatMap(l => l.airlines))]
    const total = Math.round(perAdult*adults*round)/round
    if (total <= 0) return []
    const baggage = fareBags(row.baggage?.cabin,row.baggage?.checked)
    const scheduleId = hash([legs, typeof row.tripId === 'string' ? row.tripId : null])
    return [{ id:'wego-public-'+hash([scheduleId,seller,perAdult,baggage]), scheduleId,
      provider:'Wego', kind:'flight', sourceType:'public', title:airlines[0]+' · '+origin+' – '+destination,
      origin,destination,start,...(end && {end}),tripType,market,currency,adults,
      oneWay:tripType === 'oneway', roundTrip:tripType === 'return',
      ...(baggage && {baggage}), perAdult,total,estimated:adults > 1,partial:false,airlines,legs,...(seller && {seller}),
      url:(link || url).href, linkType:link ? 'booking' : 'search', checkedAt,
      note:(adults > 1 ? 'Group estimate based on Wego’s per-person fare. ' : '') +
        'Confirm baggage and the final total with the seller.' }]
  })
}

export async function wegoPublicFares(input, {fetchImpl = fetch, signal, cursor, pause = wait} = {}) {
  const limit = AbortSignal.timeout(65000)
  const stop = signal ? AbortSignal.any([signal, limit]) : limit
  try {
    const trip = validateFlightTrip(input)
    if (trip.tripType === 'multi') return failure('Wego supports one-way and return flights.', 'unavailable')
    const {origin,destination,start,end,adults,market,currency,scan} = trip
    const fingerprint = hash([origin,destination,start,end,adults,market,currency])
    const prior = cursors.get(cursor)
    if (cursor != null && (!prior || prior.search.until <= Date.now() || prior.search.fingerprint !== fingerprint || scan)) {
      return failure('This Wego search expired. Compare fares again.', 'unavailable')
    }
    const page = prior?.page || 1, seller = prior?.seller
    const common = {siteCode:market,currencyCode:currency,locale:'en',sorting:'price_asc',pageSize:50}
    let calls = 0
    const call = args => {
      calls++
      return request(fetchImpl,stop,{...common,...args})
    }
    let data, search = prior?.search, nonstopDelay
    if (prior) {
      data = await call({searchId:search.id, page, ...(seller && {filters:{bookingSites:[seller.code]}})})
    } else {
      data = await call({newSearch:{from:origin,to:destination,fromDate:start,...(end && {toDate:end}),
        adultsCount:adults,cabinClass:'economy'}})
      const id = data?.search?.id
      validateSearch(data,trip,id,data.status === 'created' ? 0 : 1)
      search = {id,fingerprint,until:Date.now()+600000,sites:[]}
      // Honour the requested wait. Wego advises taking the last snapshot
      // after three reads, even if more sellers are still responding.
      for (let n=0; n < (scan ? 2 : 3) && data.status !== 'complete'; n++) {
        const delay = data.pollAgainInSeconds
        if (!Number.isFinite(delay) || delay < 0 || delay > 60) break
        try {
          await pause(Math.max(1,delay)*1000,null,{signal:stop})
          const next = await call({searchId:id, page})
          validateSearch(next,trip,id,page)
          data = next
        } catch (error) {
          // A failed refresh must not erase an earlier validated snapshot.
          // Explicit cancellation always wins, including during a poll delay.
          signal?.throwIfAborted()
          if (data.status !== 'incomplete' || !data.trips.length) throw error
          break
        }
        if (scan && data.trips.length) {
          // The first snapshot can be missing entire carriers even when it
          // already has one nonstop. Spend the remaining scan read on those
          // flights, on the same search and at Wego's next allowed poll.
          const seconds = data.pollAgainInSeconds
          if (data.status === 'incomplete' && Number.isFinite(seconds) && seconds >= 0 && seconds <= 60)
            nonstopDelay = Math.max(1,seconds)*1000
          break
        }
      }
      if (data.status === 'created') return failure('Wego has not returned fares yet. Try again shortly.')
      search.sites = list(data.filterOptions?.bookingSites).filter(s => code(s?.code) && label(s.name))
        // Site-wide minimums affect which broker to check first, never a trip total.
        .sort((a,b)=>(Number(a.price?.amount??a.price)||Infinity)-(Number(b.price?.amount??b.price)||Infinity))
        .slice(0,128).map(s => ({code:s.code,name:label(s.name)}))
    }
    const url = validateSearch(data,trip,search.id,page)
    const quotes = prices(data,trip,search,url,seller)
    // A price-ordered page can hide other nonstops behind cheaper connections.
    // Keep its prices and cursors independent of the filtered response.
    const full = data.metadata.hasMore === true || data.trips.length === common.pageSize
    if (!prior && calls < (scan ? 3 : 5) &&
        (nonstopDelay !== undefined || (data.status === 'complete' && full))) {
      try {
        if (nonstopDelay !== undefined) await pause(nonstopDelay,null,{signal:stop})
        const direct = await call({searchId:search.id,page:1,filters:{stops:[0]}})
        const directUrl = validateSearch(direct,trip,search.id,1)
        quotes.push(...prices(direct,trip,search,directUrl).filter(q => q.legs.every(l => l.stops === 0)))
      } catch { /* Preserve the verified page if this optional read failed. */ }
    }
    signal?.throwIfAborted()
    const sorted = [...new Map(quotes.map(q => [q.id,q])).values()].sort((a,b) => a.total-b.total)
    const {totalCandidates,hasMore} = data.metadata
    const more = !scan && hasMore === true && page < 100
    const retry = paused.get(fetchImpl)-Date.now()
    return {quotes:sorted, status:sorted.length ? 'ok' : 'empty',
      note:!sorted.length ? 'No fares matched the exact airports on this page.' :
        data.status !== 'complete' ? 'Early Wego prices. Other sellers may still respond.' :
        adults > 1 ? 'Group prices use Wego’s fare per adult.' : 'Check final fares with the seller.',
      ...(url && {searchUrl:url.href}),
      ...(retry > 0 && {wegoWaitMs:retry}),
      ...(Number.isSafeInteger(totalCandidates) && totalCandidates >= 0 && {totalCandidates}),
      ...(more && {cursor:issue(search,page+1,seller)}),
      ...(!scan && !prior && {sellers:search.sites.map(s => ({name:s.name,cursor:issue(search,1,s)}))})}
  } catch {
    signal?.throwIfAborted()
    const retry = paused.get(fetchImpl)-Date.now()
    if (retry > 0) return {...failure('Wego paused further checks. Try again later.'), wegoWaitMs:retry}
    return failure(limit.aborted ? 'Wego timed out. Try again.' :
      'Wego could not return matching fares. Please retry.')
  }
}
