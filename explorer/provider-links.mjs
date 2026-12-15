// These open supplier searches. A regional redirect may ask the traveller to
// confirm dates and passenger counts. Only supplier responses establish a fare.
function link(id, name, kind, base, query) {
  return { id, name, kind, url: query ? base + '?' + new URLSearchParams(query) : base }
}
const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date

export function providerLinks({ origin, destination, returnAirport = destination, city, country, start, end,
  adults = 1, rooms = Math.ceil(adults / 2), currency = 'INR', multiStop = false }) {
  if (![origin, destination, returnAirport].every(code => typeof code === 'string' && /^[a-z]{3}$/i.test(code))) return []
  const [from, to, back] = [origin, destination, returnAirport].map(code => code.toUpperCase())
  const place = [city, country].filter(Boolean).join(', ')
  if (from === to || from === back || !place || !/^[A-Z]{3}$/.test(currency) ||
      !Number.isInteger(adults) || adults < 1 || adults > 9 ||
      !Number.isInteger(rooms) || rooms < 1 || rooms > adults ||
      ![start, end].every(validDate) || !(end > start)) return []
  const nights = (Date.parse(end) - Date.parse(start)) / 86400000
  const day = date => date.replaceAll('-', '').slice(2)
  const split = back !== to
  const party = ' for ' + adults + (adults === 1 ? ' adult' : ' adults') + ' economy'
  const google = link('google', 'Google Flights', 'flight', 'https://www.google.com/travel/flights', {
    q: (split ? 'Multi-city flights from ' + from + ' to ' + to + ' on ' + start + ' and from ' + back + ' to ' + from + ' on ' + end
      : 'Round trip flights from ' + from + ' to ' + to + ' departing ' + start + ' returning ' + end) + party,
    curr: currency
  })
  const sky = (a, b, date, inbound) => link('skyscanner', 'Skyscanner' + (inbound ? '' : ' · ' + a + ' → ' + b),
    'flight', 'https://www.skyscanner.net/transport/flights/' +
    [a.toLowerCase(), b.toLowerCase(), day(date), ...(inbound ? [day(inbound)] : [])].join('/') + '/', {
      adults, adultsv2: adults, cabinclass: 'economy', rtn: inbound ? 1 : 0, currency
    })
  // Wego's /flights/{city}/{city}/cheapest-... pages are editorial pages.
  // Substituting airport codes such as TFS can return a 404. Prefer the API's
  // durable searchUrl when connected and otherwise open the actual search form.
  const wego = link('wego', split ? 'Wego · Multi-city' : 'Wego', 'flight', 'https://www.wego.com/flights',
    split ? undefined : { from, to, fromDate: start, toDate: end, cabin: 'economy', adults, currency })
  const flights = [google, ...(split ? [sky(from, to, start), sky(back, from, end)] : [sky(from, to, start, end)]), wego]
  if (multiStop) return flights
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
