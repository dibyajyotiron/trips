// These open searches. They do not attest to availability, final prices or
// even which parameters a supplier retains after a regional redirect.
function link(id, name, kind, base, query) {
  return { id, name, kind, url: base + '?' + new URLSearchParams(query) }
}
const slug = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function providerLinks({ origin, destination, city, country, start, end,
  adults = 1, rooms = Math.ceil(adults / 2), currency = 'INR', originCity }) {
  const from = String(origin).toLowerCase()
  const to = String(destination).toLowerCase()
  const place = [city, country].filter(Boolean).join(', ')
  if (![from, to].every(code => /^[a-z]{3}$/.test(code)) || from === to || !place ||
      !Number.isInteger(adults) || adults < 1 || !Number.isInteger(rooms) || rooms < 1 || rooms > adults ||
      ![start, end].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
        new Date(day).toISOString().slice(0, 10) === day) || !(end > start)) return []
  const nights = (Date.parse(end) - Date.parse(start)) / 86400000
  const day = date => date.replaceAll('-', '').slice(2)
  const route = from + '/' + to + '/'
  const wego = 'https://www.wego.com/flights/' + route + 'cheapest-flights-from-' +
    (slug(String(originCity || origin)) || from) + '-to-' + (slug(String(city || destination)) || to)
  return [
    link('google', 'Google Flights', 'flight', 'https://www.google.com/travel/flights', {
      q: 'Round trip flights from ' + origin + ' to ' + destination + ' departing ' + start +
        ' returning ' + end + ' for ' + adults + ' adults economy', curr: currency
    }),
    link('skyscanner', 'Skyscanner', 'flight', 'https://www.skyscanner.net/transport/flights/' +
      route + day(start) + '/' + day(end) + '/', {
      adults, adultsv2: adults, cabinclass: 'economy', rtn: 1, currency
    }),
    link('wego', 'Wego', 'flight', wego, {
      from: origin, to: destination, fromDate: start, toDate: end, cabin: 'economy', adults, currency
    }),
    link('google', 'Google Hotels', 'hotel', 'https://www.google.com/travel/search', {
      q: 'Hotels in ' + place + ' from ' + start + ' to ' + end + ' for ' + adults + ' adults, ' + rooms + ' rooms',
      checkin: start, checkout: end, adults, rooms, curr: currency
    }),
    link('agoda', 'Agoda', 'hotel', 'https://www.agoda.com/search', {
      textToSearch: place, checkIn: start, checkOut: end, los: nights, adults, rooms, children: 0, currency
    })
  ]
}
