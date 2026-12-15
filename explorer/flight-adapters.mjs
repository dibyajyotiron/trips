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

export function flightRoute(trip) {
  const first = {from:trip.origin, to:trip.destination, date:trip.start}
  return trip.tripType === 'oneway' ? [first] :
    [first,{from:trip.secondOrigin || trip.destination, to:trip.secondDestination || trip.origin, date:trip.end}]
}

export function matchesRoute(trip, legs) {
  const expected = flightRoute(trip)
  return legs.length === expected.length && legs.every((l,i) => l && l.from === expected[i].from &&
    l.to === expected[i].to && l.departure.slice(0,10) === expected[i].date)
}

const journey = trip => trip.tripType === 'oneway' ? 'One way' : trip.tripType === 'multi' ? 'Multi-city' : 'Round trip'
function flight(trip, legs, total, note, {seller, url, booking, partial, perAdult} = {}) {
  const airlines = names(legs.flatMap(l => l.airlines))
  seller = clean(seller)
  return {title: (airlines[0] || seller || 'Economy') + ' · ' + legs[0].from + ' – ' + legs[0].to,
    total, note, url, airlines, legs, ...(seller && {seller}), ...(fare(perAdult) && {perAdult}),
    linkType: booking && url ? 'booking' : 'search',
    partial: !!partial || !matchesRoute(trip,legs) || legs.some(l => !l.arrival || !l.airlines.length || l.stops == null)}
}

function googleLeg(item, trip, back) {
  const parts = list(item?.flights)
  const first = parts[0]?.departure_airport, last = parts.at(-1)?.arrival_airport
  const requested = flightRoute(trip)[back ? 1 : 0]
  if (!requested || first?.id !== requested.from || last?.id !== requested.to ||
      (item.type && String(item.type).toLowerCase().replaceAll('-',' ') !== journey(trip).toLowerCase().replaceAll('-',' ')) ||
      parts.some(s => !s || (s.travel_class && !/^economy$/i.test(s.travel_class)))) return
  const leg = direction({from:first.id, to:last.id, depart:first.time, arrive:last.time,
    minutes:item.total_duration, stops:parts.length-1, airlines:parts.map(x=>x?.airline),
    numbers:parts.map(x=>x?.flight_number)})
  if (leg && leg.departure.slice(0,10) === requested.date) return leg
}

const googlePrice = (item, trip) => fare(item?.price) && (!item.currency || item.currency === trip.currency) &&
  !(trip.adults > 1 && item.price_per_person != null && item.price_per_person >= item.price)

// Only the server keeps selection tokens. Never spread a choice onto a quote.
export function googleChoices(data, trip, back = false) {
  return [...list(data.best_flights), ...list(data.other_flights)].flatMap(item => {
    const token = back || trip.tripType === 'oneway' ? item?.booking_token : item?.departure_token
    if (typeof token !== 'string' || !token.trim() || token.length > 8192 || !googlePrice(item,trip)) return []
    const leg = googleLeg(item,trip,back)
    return leg ? [{leg, token, total:item.price, perAdult:item.price_per_person}] : []
  }).sort((a,b) => a.total-b.total)
}

export function googleFlights(choices, trip, web) {
  const note = trip.tripType === 'oneway' ? 'One-way search. Confirm luggage and final fees on Google Flights.' :
    journey(trip) + ' search. Only the first leg is shown. Choose the next flight to confirm the total.'
  return choices.map(({leg,total,perAdult}) => flight(trip,[leg], total, note,
    {url:web, perAdult}))
}

// A scan can match the two legs using the echoed departure token without
// looking up sellers. The second response carries the complete ticket price.
export function googlePair(trip, out, back) {
  return flight(trip,[out.leg,back.leg], back.total,
    journey(trip) + ' search. Recheck the selected flights and seller on Google Flights.',
    {perAdult:back.perAdult})
}

// The booking token overrides route filters. Require the selected itinerary
// in the final response, and never stitch separate tickets or post booking data.
export function googleSellers(data, trip, out, back) {
  const selected = list(data.selected_flights)
  if (selected.length !== flightRoute(trip).length) return []
  const legs = selected.map((item,i) => googleLeg(item,trip,i===1))
  if (!matchesRoute(trip,legs) || !legs.every((leg,i) => {
    const requested = i ? back.leg : out.leg
    return leg.departure === requested.departure && leg.arrival === requested.arrival &&
      leg.stops === requested.stops && leg.flightNumbers.length &&
      leg.flightNumbers.join('|') === requested.flightNumbers.join('|')
  })) return []
  return list(data.booking_options).flatMap(option => {
    const item = option?.together
    if (option?.separate_tickets || !googlePrice(item,trip) || !clean(item.book_with)) return []
    return [flight(trip,legs, item.price, journey(trip) + ', one booking. Recheck this seller and total on Google Flights.',
      {seller:item.book_with, perAdult:item.price_per_person})]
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
      return [flight(trip, legs, Number(p.amount) / units.get(p.unit),
        journey(trip) + ', one booking. Check baggage and transfer conditions.',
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
export const wegoPrice = (p,trip) => fare(p?.total) && (!p.currencyCode || p.currencyCode === trip.currency) &&
  (!p.currency || p.currency === trip.currency) && (!p.scope || /^(?:whole[_ -]?)?party(?:[_ -]?total)?$/i.test(p.scope))

export function wegoFlights(trip, card, detail, dictionary, settled, web, bookingLink) {
  if (!wegoPrice(card.price,trip)) return []
  let legs = wegoLegs(card.legs, dictionary), fares = []
  if (detail) {
    if (detail.tripId !== card.tripId || (detail.metadata?.currencyCode && detail.metadata.currencyCode !== trip.currency) ||
        (detail.currencyCode && detail.currencyCode !== trip.currency)) return []
    legs = wegoLegs(detail.return ? [detail.outbound, detail.return] : [detail.outbound],dictionary)
    fares = list(detail.fares).filter(f => wegoPrice(f?.price,trip))
  }
  if (!matchesRoute(trip, legs)) return []
  // A summary card has no seller. Preserve it as a preview only when there
  // are no valid detailed prices for this flight.
  const note = journey(trip) + ' for the group. Check any payment fees, bags and self-transfers.'
  if (!fares.length) return [flight(trip, legs, card.price.total, note, {url:web, partial:true})]
  return fares.map(row => {
    const booking = bookingLink(row.handoffUrl)
    return flight(trip, legs, row.price.total, note, {url:booking || web, booking,
      seller:clean(row.providerName) || row.providerCode, partial:!settled})
  })
}
