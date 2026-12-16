import { googleFlightSearchUrl } from './google-public.mjs'
import { marketFor, skyHost, skyMarket, wegoHost } from './markets.mjs'

// These open supplier searches. A regional redirect may ask the traveller to
// confirm dates and passenger counts. Only supplier responses establish a fare.
function link(id, name, kind, base, query) {
  return { id, name, kind, url: query ? base + '?' + new URLSearchParams(query) : base }
}
const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date

const airport = code => typeof code === 'string' && /^[a-z]{3}$/i.test(code) ? code.toUpperCase() : ''
export function providerLinks({ origin, destination, returnAirport = destination, city, country, start, end,
  adults = 1, rooms = Math.ceil(adults / 2), currency = 'INR', market, multiStop = false,
  tripType = 'return', secondOrigin, secondDestination, nearOrigin, nearDestination }) {
  if (!['oneway', 'return', 'multi'].includes(tripType)) return []
  const oneWay = tripType === 'oneway'
  const multi = tripType === 'multi'
  const from = airport(origin), to = airport(destination)
  const back = airport(multi ? secondOrigin : returnAirport)
  const last = multi ? airport(secondDestination) : from
  if (!from || !to || from === to || !validDate(start) ||
      !Number.isInteger(adults) || adults < 1 || adults > 9 ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return []
  if (!oneWay && (!back || !last || back === last || !validDate(end) ||
      end < start || (!multi && start === end))) return []
  const region = marketFor({ origin: from, market })
  const split = multi || (!oneWay && back !== to)
  const google = link('google','Google Flights','flight',googleFlightSearchUrl({
    origin:from,destination:to,returnAirport:back,start,end,adults,currency,tripType,
    secondOrigin:back,secondDestination:last,market:region
  }))
  const day = date => date.replaceAll('-', '').slice(2)
  // Skyscanner's website can expand either endpoint of a route. Its Live
  // Prices API has different fields. Keep split journeys airport-specific.
  // https://developers.skyscanner.net/docs/referrals/flights-parameters
  const sky = (a, b, date, inbound) => link('skyscanner', 'Skyscanner' + (split ? ' · ' + a + ' → ' + b : ''),
    'flight', 'https://' + skyHost(region) + '/transport/flights/' +
    [a.toLowerCase(), b.toLowerCase(), day(date), ...(inbound ? [day(inbound)] : [])].join('/') + '/', {
      adults, adultsv2: adults, cabinclass: 'economy', rtn: inbound ? 1 : 0, currency,
      market: skyMarket(region), locale: 'en-GB', sortby: 'cheapest',
      ...(!split && nearOrigin === true && { outboundaltsenabled: true }),
      ...(!split && nearDestination === true && { inboundaltsenabled: true })
    })
  // Only the Wego API issues a durable dated handoff. Open its local form
  // otherwise, never an editorial /cheapest-flights-... page. A multi-city
  // journey cannot be represented as a return to the first airport.
  const wego = link('wego', split ? 'Wego · Multi-city' : 'Wego', 'flight', 'https://' + wegoHost(region) + '/flights', {
    siteCode: region, locale: 'en', currency, cabin: 'economy', adults,
    ...(!split && { from, to, fromDate: start, ...(!oneWay && { toDate: end }) })
  })
  const flights = [google, sky(from, to, start, !split && !oneWay ? end : undefined),
    ...(split ? [sky(back, last, end)] : []), wego]
  const place = [city, country].filter(Boolean).join(', ')
  if (oneWay || multi || multiStop || !place) return flights
  if (!Number.isInteger(rooms) || rooms < 1 || rooms > adults) return []
  const nights = (Date.parse(end) - Date.parse(start)) / 86400000
  return [
    ...flights,
    link('google', 'Google Hotels', 'hotel', 'https://www.google.com/travel/search', {
      q: 'Hotels in ' + place + ' from ' + start + ' to ' + end + ' for ' + adults + ' adults, ' + rooms + ' rooms',
      checkin: start, checkout: end, adults, rooms, curr: currency
    }),
    link('agoda', 'Agoda', 'hotel', 'https://www.agoda.com/search', {
      textToSearch: place, checkIn: start, checkOut: end, los: nights, adults, rooms, children: 0, currency
    })
  ]
}
