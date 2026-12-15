// Keep only display-safe data. The supplier's booking/session IDs, tokens,
// airline artwork and undated links have no place in the saved trip.
const list = value => Array.isArray(value) ? value : []
const clean = value => typeof value === 'string' && value.trim().length <= 80 &&
  !/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|https?:|www\./i.test(value) ? value.trim() : ''
const names = values => [...new Set(values.map(clean).filter(Boolean))].slice(0, 12)
const pad = x => String(x).padStart(2, '0')
const count = x => Number.isSafeInteger(x) && x >= 0
const fare = x => typeof x === 'number' && Number.isFinite(x) && x > 0

// Departure dates are airport-local. A UTC conversion can change the day.
function timestamp(input) {
  if (input && typeof input === 'object') {
    const {year, month, day, hour, minute} = input
    if (![year, month, day, hour, minute].every(count)) return
    input = year + '-' + pad(month) + '-' + pad(day) + 'T' + pad(hour) + ':' + pad(minute)
  }
  if (typeof input !== 'string') return
  const match = /^(\d{4}-\d\d-\d\d)[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.exec(input)
  if (match && Number.isFinite(Date.parse(input.replace(' ','T'))) &&
      new Date(match[1]).toISOString().slice(0,10) === match[1]) return match[1] + 'T' + match[2] + ':' + match[3]
}

function direction({from, to, depart, arrive, minutes, stops, airlines, numbers}) {
  const departure = timestamp(depart), arrival = timestamp(arrive)
  if (!departure || (arrive != null && !arrival)) return
  return {from, to, departure, ...(arrival && {arrival}),
    ...(count(minutes) && minutes > 0 && {minutes}), ...(count(stops) && {stops}),
    airlines: names(airlines), flightNumbers: names(numbers)}
}

export function matchesRoute(trip, legs) {
  return legs.length === 2 && legs.every((l,i) => l && l.from === (i ? trip.destination : trip.origin) &&
    l.to === (i ? trip.origin : trip.destination) && l.departure.slice(0,10) === (i ? trip.end : trip.start))
}

function flight(legs, total, note, {seller, url, booking, partial, perAdult} = {}) {
  const airlines = names(legs.flatMap(l => l.airlines))
  seller = clean(seller)
  return {title: (airlines[0] || seller || 'Economy') + ' · ' + legs[0].from + ' – ' + legs[0].to,
    total, note, url, airlines, legs, ...(seller && {seller}), ...(fare(perAdult) && {perAdult}),
    linkType: booking && url ? 'booking' : 'search',
    partial: !!partial || legs.length !== 2 || legs.some(l => !l.arrival || !l.airlines.length || l.stops == null)}
}

// The first Google Flights response is a round-trip search with only an
// outbound schedule. The price belongs to the search, never multiply it by
// passenger count or attach a guessed return leg or carrier.
export function googleFlights(data, trip, web) {
  const rows = [...list(data.best_flights), ...list(data.other_flights)]
  return rows.flatMap(item => {
    const parts = list(item?.flights)
    if (!parts.length || !item.departure_token || !fare(item.price) ||
        (item.type && !/^round trip$/i.test(item.type)) || (item.currency && item.currency !== trip.currency) ||
        (item.price_per_person != null && trip.adults > 1 && item.price_per_person === item.price)) return []
    const first = parts[0]?.departure_airport, last = parts.at(-1)?.arrival_airport
    if (first?.id !== trip.origin || last?.id !== trip.destination) return []
    const leg = direction({from:first.id, to:last.id, depart:first.time, arrive:last.time,
      minutes:item.total_duration, stops:parts.length-1, airlines:parts.map(x=>x?.airline),
      numbers:parts.map(x=>x?.flight_number)})
    if (!leg || leg.departure.slice(0,10) !== trip.start) return []
    return [flight([leg], item.price,
      'Round-trip search. Only the outbound schedule is shown. Choose a return to confirm the total.',
      {url:web, perAdult:item.price_per_person})]
  })
}

const units = new Map([['PRICE_UNIT_WHOLE', 1], ['PRICE_UNIT_CENTI', 100],
  ['PRICE_UNIT_MILLI', 1000], ['PRICE_UNIT_MICRO', 1000000]])

function skyLeg(results, id) {
  const l = results.legs?.[id]
  if (!l) return
  const segments = list(l.segmentIds).map(key => results.segments?.[key]).filter(Boolean)
  const carrier = key => results.carriers?.[key]
  const ids = [...list(l.marketingCarrierIds), ...segments.map(s => s.marketingCarrierId)]
  return direction({from:results.places?.[l.originPlaceId]?.iata, to:results.places?.[l.destinationPlaceId]?.iata,
    depart:l.departureDateTime, arrive:l.arrivalDateTime, minutes:l.durationInMinutes, stops:l.stopCount,
    airlines:ids.map(key => carrier(key)?.name || carrier(key)?.iata),
    numbers:segments.map(s => {
      const n = clean(s.marketingFlightNumber), prefix = clean(carrier(s.marketingCarrierId)?.iata)
      return n && prefix && /^\d/.test(n) ? prefix+' '+n : n
    })})
}

export function skyFlights(results, trip, complete, link) {
  return Object.values(results.itineraries || {}).flatMap(it => {
    const legs = list(it?.legIds).map(id => skyLeg(results, id))
    if (!matchesRoute(trip, legs)) return []
    return list(it.pricingOptions).flatMap(option => {
      const p = option?.price, items = list(option?.items)
      if (!units.has(p?.unit) || !/^\d+(\.\d+)?$/.test(p.amount) ||
          (p.currency && p.currency !== trip.currency) || items.length !== 1 ||
          /STALE|FAILED|UNAVAILABLE/.test(p.updateStatus || '')) return []
      const sellerId = items[0]?.agentId || option.agentIds?.[0]
      const seller = results.agents?.[sellerId]?.name
      const url = link(items[0]?.deepLink)
      return [flight(legs, Number(p.amount) / units.get(p.unit),
        'Round trip, one booking. Check baggage and transfer conditions.',
        {seller, url, booking:true, partial:!complete || /PENDING|INCOMPLETE/.test(p.updateStatus || '')})]
    })
  })
}

export function wegoLegs(legs, dictionary = []) {
  const labels = new Map(list(dictionary).map(row => [row?.code || row?.value, row?.name]))
  return list(legs).map(l => {
    if (!l) return
    const carriers = list(l.airlines)
    const airlines = carriers.map((a,i) => typeof a === 'object' ? a?.name || a?.code :
      l.airlinesDetail?.[i]?.name || labels.get(a) || a)
    if (!airlines.length) airlines.push(...list(l.airlinesDetail).map(a => a?.name || a?.code))
    return direction({from:l.from, to:l.to, depart:l.departsAt, arrive:l.arrivesAt,
      minutes:l.durationMinutes, stops:l.stops, airlines,
      numbers:list(l.segments).map(s => s?.flightNumber || s?.marketingFlightNumber)})
  })
}

// Wego's total is for the party. Only attach a seller and its handoff
// to a price from that very fare. Never present the first OTA as the
// seller of a cheaper, unrelated search card.
export function wegoFlights(trip, card, detail, dictionary, settled, web, bookingLink) {
  const valid = p => fare(p?.total) && (!p.currencyCode || p.currencyCode === trip.currency) &&
    (!p.currency || p.currency === trip.currency) && (!p.scope || /^(?:whole[_ -]?)?party(?:[_ -]?total)?$/i.test(p.scope))
  if (!valid(card.price)) return []
  let legs = wegoLegs(card.legs, dictionary), fares = []
  if (detail) {
    if (detail.tripId !== card.tripId || (detail.metadata?.currencyCode && detail.metadata.currencyCode !== trip.currency) ||
        (detail.currencyCode && detail.currencyCode !== trip.currency)) return []
    legs = wegoLegs([detail.outbound, detail.return],dictionary)
    fares = list(detail.fares).filter(f => valid(f?.price))
  }
  if (!matchesRoute(trip, legs)) return []
  // A summary card has no seller. Preserve it as a preview only when there
  // are no valid detailed prices for this flight.
  const note = 'Round trip for the group. Check any payment fees, bags and self-transfers.'
  if (!fares.length) return [flight(legs, card.price.total, note, {url:web, partial:true})]
  return fares.map(row => {
    const booking = bookingLink(row.handoffUrl)
    return flight(legs, row.price.total, note, {url:booking || web, booking,
      seller:clean(row.providerName) || row.providerCode, partial:!settled})
  })
}
