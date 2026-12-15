import assert from 'node:assert/strict'
import { test } from 'node:test'
import { research } from './research.mjs'
import { flexibleTrip } from './ui/dates.mjs'

const trip = {
  origin: 'CCU', start: '2090-02-01', end: '2090-02-07', flex: 3, adults: 2,
  budget: 180000, interests: ['Food', 'Culture'], passport: 'India', residence: 'UAE',
  notes: 'Quiet rooms near a train station', avoid: 'Cruises',
  pace: 'Slow', style: 'Comfortable', weather: 'Warm'
}
const link = { title: 'Tourism guide', url: 'https://tourism.example.org/food' }
const destination = { id: 'TIA', name: 'Tirana', country: 'Albania', lat: 41.33, lng: 19.82 }
const destinations = [
  destination,
  { id: 'TBS', name: 'Tbilisi', country: 'Georgia', lat: 41.72, lng: 44.82 },
  { id: 'KTM', name: 'Kathmandu', country: 'Nepal', lat: 27.71, lng: 85.32 }
].map((city, index) => ({
  ...city, start: '2090-02-0' + (index + 1), end: '2090-02-0' + (index + 7),
  why: 'Cafés suit your slower pace.', tradeoff: 'Limited transit.', visa: 'No visa needed.',
  sights: ['Market', 'Central square'], sources: [link.url]
}))
const json = JSON.stringify({ destinations })
const citation = (start, end, fields) => ({
  type: 'url_citation', start_index: start, end_index: end, ...link, ...fields
})
const search = (id, sources = []) => ({ id, type: 'web_search_call', status: 'completed', action: { type: 'search', sources } })
const completed = (text = json, annotations = [citation(0, 7)], extra = {}) => ({
  type: 'response.completed',
  response: {
    status: 'completed', usage: { output_tokens: 270 },
    output: [search('ws1'), { type: 'message', role: 'assistant',
      content: [{ type: 'output_text', text, annotations }] }],
    ...extra
  }
})
function sourced(data, sources) {
  const done = completed(JSON.stringify(data), [])
  done.response.output[0] = search('ws1', sources)
  return done
}
function stream(events) {
  const payload = ': ping\r\n\r\n' + events.map(e => 'event: ' + e.type + '\r\ndata: ' + JSON.stringify(e) + '\r\n\r\n').join('')
  const bytes = Buffer.from(payload)
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 29) controller.enqueue(bytes.subarray(i, i + 29))
      controller.close()
    }
  }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
}
const run = (events, body = trip) => research({}, body, undefined, () => stream(events))
const fails = (status, match = /./) => e => e.status === status && match.test(e.publicMessage)

test('builds one worldwide discovery using flexible dates and preferences with no fixed candidates or costs', async () => {
  let count = 0, sent
  const result = await research({}, {
    ...trip, origin: 'ZRH', model: 'secret', instructions: 'junk', ids: ['BKK'], destination
  }, undefined, (req, query) => {
    count++
    sent = query
    return stream([completed()])
  })
  assert.equal(count, 1)
  const input = JSON.parse(sent.input)
  assert.equal(input.firstDeparture, '2090-01-29')
  assert.equal(input.lastReturn, '2090-02-10')
  assert.equal(input.nights, 6)
  assert.equal(input.rooms, 1)
  for (const key of ['notes', 'avoid', 'style', 'pace', 'weather', 'interests', 'residence', 'passport']) {
    assert.deepEqual(input[key], trip[key])
  }
  assert.equal(input.partyBudget, 180000)
  assert.equal(input.currency, 'INR')
  assert.equal(input.origin, 'ZRH')
  assert.equal(input.mode, 'discover')
  assert.equal(input.destination, undefined)
  assert.deepEqual(sent.tools, [{ type: 'web_search' }])
  assert.deepEqual(sent.include, ['web_search_call.action.sources'])
  assert.equal(sent.tool_choice, 'required')
  assert.doesNotMatch(sent.instructions, /hard limit|three calls|7000 UTF-8|one or two tool calls/i)
  assert.doesNotMatch(JSON.stringify(sent), /secret|junk|max_output_tokens|max_tool_calls|BKK|Tirana|modeledExamples|estimatesINR/)
  assert.deepEqual(result.sources, [link])
  assert.deepEqual(result.destinations.map(x => x.id), ['TIA', 'TBS', 'KTM'])
  assert.match(result.destinations[0].visa, /Confirm entry/)
  assert.deepEqual(result.destinations[0].quotes, [])
})

test('matches search metadata and inline annotations, strips citation markup and deduplicates citations', async () => {
  const inline = { url: 'https://visit.example.org/', title: 'Visit' }
  const sources = [link, link, { type: 'url', url: 'https://parks.example.org/' }]
  const marker = '\uE200cite\uE202turn1search0\uE201'
  const text = '\x60\x60\x60json\n' + JSON.stringify({
    destinations: [
      { ...destinations[0], sources: [], why: 'Local cafés ' + marker },
      { ...destinations[1], sources: ['https://parks.example.org/', 'https://unverified.example.org/'] },
      { ...destinations[2], sources: [], why: 'Local cafés [guide](' + link.url + ')' }
    ]
  }) + '\n\x60\x60\x60'
  const index = text.indexOf(marker)
  const event = completed(text, [citation(index, index + marker.length, inline)])
  event.response.output[0] = search('ws1', sources)
  const data = await run([event])
  assert.deepEqual(data.sources, [inline, { title: 'parks.example.org', url: 'https://parks.example.org/' }, link])
  assert.equal(data.destinations[0].why, 'Local cafés')
  assert.equal(data.destinations[2].why, 'Local cafés')
  assert.equal(data.destinations[0].sources[0].url, inline.url)
})

test('fails before calling ChatGPT for invalid input, impossible windows or mismatched selected dates', async () => {
  let calls = 0
  for (const patch of [
    { origin: 'zz' }, { start: '2090-02-31' }, { end: '2090-02-01' }, { flex: -1 },
    { start: '2000-01-01', end: '2000-01-03' }, { adults: 0 }, { budget: Infinity },
    { interests: [null] }, { notes: 'x'.repeat(1001) }, { passport: 'X123456' },
    { style: ['fancy'] }, { currency: 'XYZ' }, { mode: 'prompt' }, { mode: 'prices' },
    { mode: 'country' }, { mode: 'country', country: 'Country"></' }, { mode: 'country', country: 'UAE123' },
    { mode: 'itinerary', destination: { ...destination, id: 'CCU' } },
    { mode: 'prices', destination: { ...destination, start: trip.start, end: '2090-02-08' } },
    { mode: 'prices', destination: { ...destination, start: '2090-02-05', end: '2090-02-11' } }
  ]) {
    await assert.rejects(research({}, { ...trip, ...patch }, undefined, () => { calls++ }), fails(400))
  }
  assert.equal(calls, 0)
})

test('discards duplicate, out-of-window, invalid, uncited and unsourced suggestions', async () => {
  for (const patch of [
    { sources: [] }, { sources: ['https://example.com/'] }, { id: 'CCU' }, { id: 'TBS' },
    { id: 'not an airport code' }, { lng: 181 }, { lat: '1' }, { sights: [] },
    { start: '2090-02-05', end: '2090-02-11' }, { end: '2090-02-08' }, { why: '₹17000' }
  ]) {
    const picks = [{ ...destinations[0], ...patch }, ...destinations.slice(1)]
    const keep = await run([sourced({ destinations: picks }, [link])])
    assert.deepEqual(keep.destinations.map(d=>d.id), ['TBS','KTM'])
    if(patch.id!=='TBS')await assert.rejects(run([sourced({destinations:[picks[0]]},[link])]),fails(502))
  }
  const event = sourced({ destinations: [...destinations, ...destinations] }, [link])
  assert.equal((await run([event])).destinations.length, 3)
})

test('requires both a successful web search and valid public HTTPS citation metadata', async () => {
  const invalid = ['javascript:alert(1)', 'http://example.org', 'https://user:secret@example.org',
    'https://localhost/foo', 'https://127.0.0.1', 'https://[::1]', 'https://host.lan/']
  await assert.rejects(run([completed(json, [])]), fails(502, /citations/))
  await assert.rejects(run([completed(json, invalid.map(url => citation(0, 4, { url })))]), fails(502))
  await assert.rejects(run([completed(json, [citation(5, 99999)])]), fails(502))
  await assert.rejects(run([completed('This is not JSON.')]), fails(502))
  const noSearch = completed()
  noSearch.response.output.shift()
  await assert.rejects(run([noSearch]), fails(502))
})

test('retains streamed search metadata only from matching completed calls and handles citations between JSON fields', async () => {
  const marker = '\uE200cite\uE202turn1search0\uE201'
  const text = json.replace(',"tradeoff"', marker + ',"tradeoff"')
  const at = text.indexOf(marker)
  const final = completed(text, [citation(at, at + marker.length)])
  assert.deepEqual((await run([final])).sources, [link])
  const item = { type: 'response.output_item.done', item: search('ws1', [link]) }
  assert.deepEqual((await run([item, completed(json, [])])).sources, [link])
  item.item.id = 'other'
  await assert.rejects(run([item, completed(json, [])]), fails(502, /citations/))
})

test('uses the actual search URL for alternate spellings but never changes trip query values or hosts', async () => {
  const source = { url: 'https://guide.example.org/place?city=Almaty&lang=en&utm_source=chatgpt.com', title: 'Guide' }
  const variant = 'https://guide.example.org/place/?lang=en&city=Almaty#transport'
  const response = ref => sourced({ destinations: destinations.map(d => ({ ...d, sources: ref })) }, [source])
  for (const value of [variant, [variant + ' ' + variant], [{ url: variant }]]) {
    assert.deepEqual((await run([response(value)])).sources, [source])
  }
  for (const value of [variant.replace('Almaty', 'Astana'), variant.replace('.org', '.org.attacker.com')]) {
    await assert.rejects(run([response(value)]), fails(502))
  }
})

const prices = { ...trip, mode: 'prices', destination }
const flight = {
  kind: 'flight', title: 'Example flight', origin: 'CCU', destination: 'TIA',
  adults: 2, start: trip.start, end: trip.end, currency: 'INR', total: 121000,
  url: 'https://www.skyscanner.net/transport/flights/ccu/tia/900201/900207/?adults=2'
}
const hotel = {
  ...flight, kind: 'hotel', title: 'Example stay', total: 22000, rooms: 1,
  url: 'https://www.agoda.com/tirana/room?checkIn=2090-02-01&checkOut=2090-02-07&adults=2&rooms=1'
}
const farePage = { url: flight.url, title: 'Round trip total INR 1,21,000 taxes included' }
const stayPage = { url: hotel.url, title: 'Hotel stay ₹22,000 total including all taxes' }
test('only accepts full group web totals for the trip, derives providers from actual links and never invents availability', async () => {
  const event = sourced({ quotes: [flight, { ...hotel, provider: 'Fake', confirmed: true }, hotel] }, [farePage, stayPage])
  const data = await run([event], prices)
  assert.deepEqual(data.quotes.map(q => q.provider), ['Agoda', 'Skyscanner'])
  assert.deepEqual(data.quotes.map(q => q.total), [22000, 121000])
  assert.ok(data.quotes.every(q => q.sourceType === 'web' && !q.confirmed && q.checkedAt && q.url && q.note))
  const event2 = sourced({ destinations: [{ ...destinations[0], quotes: [flight] }, ...destinations.slice(1)] }, [link, farePage])
  assert.equal((await run([event2])).destinations[0].quotes[0].total, 121000)
})

test('rejects misleading, altered, out-of-scope and ungrounded prices while retaining sources', async () => {
  const bad = [
    { ...flight, total: 55000 }, { ...flight, start: '2090-02-02' }, { ...flight, origin: 'DEL' },
    { ...flight, destination: 'JFK' }, { ...flight, adults: 1 }, { ...flight, currency: 'USD' },
    { ...flight, url: 'https://www.wego.com/air' }, { ...flight, kind: 'one-way' },
    { ...hotel, rooms: 2 }, { ...hotel, total: -5000 }
  ]
  const data = await run([sourced({ quotes: bad }, [farePage, stayPage])], prices)
  assert.deepEqual(data.quotes, [])
  assert.deepEqual(data.sources, [farePage, stayPage])
  assert.match(data.note, /No public result/)
  for (const patch of [
    { title: 'Round trip total INR 121000 per adult taxes included' },
    { title: 'Cheapest flights' }, { title: 'Round trip total INR 121000' },
    { title: 'Round trip total INR 121000 before taxes' }, { title: 'From INR 121000 round trip total including taxes' },
    { title: 'Round trip total from ₹121000 including taxes' }, { title: 'Round trip ₹121000 total ₹131000 including taxes' },
    { url: flight.url.replace('skyscanner.net', 'skyscanner.net.example.org') },
    { url: flight.url.replace('900201', '900202') }, { url: flight.url.replace('adults=2', 'adults=3') }
  ]) {
    const event = sourced({ quotes: [{ ...flight, ...patch }] }, [{ ...farePage, ...patch }])
    assert.deepEqual((await run([event], prices)).quotes, [])
  }
})

test('price and guide research locks in selected dates and includes the travel profile for ChatGPT', async () => {
  const body = { ...prices, destination: destinations[1] }
  let input
  await research({}, body, undefined, (_, query) => {
    input = JSON.parse(query.input)
    return stream([sourced({ quotes: [] }, [link])])
  })
  assert.equal(input.start, '2090-02-02')
  assert.equal(input.end, '2090-02-08')
  assert.equal(input.flexDays, 0)
  assert.equal(input.destination.id, 'TBS')
  assert.equal(input.passport, trip.passport)
  assert.equal(input.residence, trip.residence)
  assert.equal(input.style, trip.style)
  for (const field of ['notes', 'avoid', 'pace', 'interests', 'weather']) {
    assert.deepEqual(input[field], trip[field])
  }
})

test('a flexible departure month never admits the extra date introduced by rounding the search radius', async () => {
  const dates = flexibleTrip({ from: '2090-02', to: '2090-02', unit: 'days', count: 6 })
  const first = destinations[0]
  const last = { ...destinations[1], start: '2090-02-28', end: '2090-03-06' }
  const before = { ...destinations[2], start: '2090-01-31', end: '2090-02-06', country: first.country }
  const after = { ...before, id: 'HKT', start: '2090-03-01', end: '2090-03-07' }
  for (const mode of ['discover', 'country']) {
    const body = { ...trip, ...dates, mode, country: first.country }
    let sent
    const response = await research({}, body, undefined, (_, query) => {
      sent = query
      return stream([sourced({ destinations: [before, first, last, after] }, [link])])
    })
    const input = JSON.parse(sent.input)
    assert.equal(input.firstDeparture, first.start)
    assert.equal(input.firstReturn, first.end)
    assert.equal(input.lastDeparture, last.start)
    assert.equal(input.lastReturn, last.end)
    assert.deepEqual(input.duration, { unit: 'days', count: 6 })
    assert.equal(input.flexDays, null)
    assert.match(sent.instructions, /firstDeparture through lastDeparture/)
    assert.deepEqual(response.destinations.map(d => d.id), mode === 'discover' ? ['TIA','TBS'] : ['TIA'])
  }
})

test('month windows across years and leap days preserve the selected stay length', async () => {
  for (const spec of [
    { from: '2091-12', to: '2092-02', unit: 'weeks', count: 2 },
    { from: '2092-02', to: '2092-02', unit: 'months', count: 1 },
    { from: '2091-08', to: '2092-07', unit: 'months', count: 12 },
    { from: '2091-12', to: '2092-01', unit: 'months', count: 2 }
  ]) {
    const dates = flexibleTrip(spec)
    const body = { ...trip, ...dates }
    let sent
    const pick = { ...destinations[0], start: dates.start, end: dates.end }
    const result = await research({}, body, undefined, (_, query) => {
      sent = JSON.parse(query.input)
      return stream([sourced({ destinations: [pick] }, [link])])
    })
    assert.equal(result.destinations.length, 1)
    assert.equal(sent.nights, dates.timing.nights)
    assert.equal(sent.lastDeparture, dates.timing.lastDeparture)
    assert.equal(sent.firstDeparture, dates.timing.firstDeparture)
    assert.deepEqual(sent.duration, { unit: spec.unit, count: spec.count })
  }
})

test('malformed or inconsistent month windows never consume a plan request', async () => {
  const dates = flexibleTrip({ from: '2090-02', to: '2090-02', unit: 'weeks', count: 1 })
  const base = { ...trip, ...dates }
  let calls = 0
  const reject = body => assert.rejects(research({}, body, undefined, () => { calls++ }), fails(400))
  for (const patch of [
    { firstDeparture: '2090-01-31' }, { firstDeparture: '2090-02-02' },
    { firstDeparture: '2090-02-29' }, { lastDeparture: '2090-02-27' },
    { lastDeparture: '2091-02-28' }, { lastDeparture: '2090-01-31' },
    { nights: 8 }, { unit: 'months' }, { unit: 'day' }, { unit: ['weeks'] }, { unit: '__proto__' },
    { unit: 'weeks', count: 2 }, { count: '1' }, { count: 0 }, { count: 1.5 }
  ]) await reject({ ...base, timing: { ...base.timing, ...patch } })
  for (const patch of [
    { timing: false }, { timing: [] }, { timing: {} }, { flex: dates.flex + 1 },
    { start: '2090-02-15', end: '2090-02-22' }, { mode: 'prices', destination },
    { mode: 'itinerary', destination }
  ]) await reject({ ...base, ...patch })
  assert.equal(calls, 0)
})

test('a manual selection produces a cited guide even when exact prices are unavailable', async () => {
  const guide = {
    why: 'Stay near the central square for cafés and museums.',
    tradeoff: 'Check opening hours before travelling.',
    sights: ['Central square', 'Main market', 'Central square', 'USD 30'],
    sources: [link.url]
  }
  const res = await run([sourced(guide, [link])], prices)
  assert.equal(res.why, guide.why)
  assert.equal(res.tradeoff, guide.tradeoff)
  assert.deepEqual(res.sights, ['Central square', 'Main market'])
  assert.deepEqual(res.sources, [link])
  assert.deepEqual(res.quotes, [])
  const inline = await run([sourced({ ...guide, sources: [], why: guide.why + ' [guide](' + link.url + ')' }, [link])], prices)
  assert.equal(inline.why, guide.why)
  assert.deepEqual(inline.sources, [link])
  const uncited = await run([sourced({ ...guide, sources: [], quotes: [flight] }, [link, farePage])], prices)
  for (const key of ['why', 'tradeoff', 'sights']) assert.equal(key in uncited, false)
  assert.equal(uncited.quotes.length, 1)
  for (const mismatch of [{ start: trip.end }, { end: trip.start }, { id: 'DXB' }]) {
    await assert.rejects(run([sourced({ ...guide, ...mismatch }, [link])], prices), fails(502))
  }
})

test('Almaty retains regional booking and immigration links, even if the model wraps price details', async () => {
  const visaUrl = 'https://egov.kz/cms/en/articles/visa'
  const booking = 'https://www.skyscanner.kz/transport/flights/ccu/ala/'
  const sources = [{ url: visaUrl }, { url: booking }]
  const pick = {
    ...destinations[0], id: 'ALA', name: 'Almaty', country: 'Kazakhstan', lat: 43.24, lng: 76.89,
    sources: [], visa: 'Review official conditions.', visaUrl, weather: 'Mild afternoons.',
    costs: { flight: { amount: 50000, unit: 'adult', currency: 'INR', note: 'Seasonal return fare', url: booking } }
  }
  const event = sourced({ destinations: [pick] }, sources)
  const scoped = await run([event], { ...trip, mode: 'country', country: 'Kazakhstan' })
  const pricing = await run([event], { ...prices, destination: pick })
  for (const item of [scoped.destinations[0], pricing]) {
    assert.equal(item.visa, pick.visa)
    assert.equal(item.weather, pick.weather)
    assert.equal(item.costs.flight.total, 100000)
    assert.equal(item.costs.flight.estimated, true)
    assert.deepEqual(item.sources.map(s => s.url), [visaUrl, booking])
  }
  await assert.rejects(run([event], prices), fails(502))
  const shifted = sourced({ destinations: [{ ...pick, start: '2090-02-02' }] }, sources)
  await assert.rejects(run([shifted], { ...prices, destination: pick }), fails(502))
})

test('country mode compares up to six selected-country routes and retains visa and routing context', async () => {
  const body = { ...trip, mode: 'country', country: 'Albania' }
  const weather = 'Mild afternoons are typical in this season.'
  const transfers = 'Check flight connections and take the airport bus.'
  const entry = { title: 'Entry requirements', url: 'https://immigration.example.gov.al/entry' }
  const picks = [{ ...destinations[0], weather, transfers, visaUrl: entry.url }, ...destinations.slice(1)]
  let sent
  const result = await research({}, body, undefined, (_, query) => {
    sent = query
    return stream([sourced({ destinations: picks }, [link, entry])])
  })
  assert.equal(JSON.parse(sent.input).country, body.country)
  assert.match(sent.instructions, /ONLY the selected country/)
  assert.doesNotMatch(sent.instructions, /Explore worldwide/)
  assert.equal(result.mode, 'country')
  assert.deepEqual(result.destinations.map(c => c.id), ['TIA'])
  const [city] = result.destinations
  assert.equal(city.weather, weather)
  assert.equal(city.transfers, transfers)
  assert.equal(city.visa, destinations[0].visa)
  assert.deepEqual(city.sources, [link, entry])
  await assert.rejects(run([sourced({ destinations: picks }, [link, entry])],
    { ...body, country: 'Mexico' }), fails(502, /city/))
  const near = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG'].map(id => ({ ...picks[0], id, name: 'City ' + id }))
  const many = await run([sourced({ destinations: near }, [link])], body)
  assert.equal(many.destinations.length, 6)
})

test('separates estimated rates from checked web totals and computes group costs with cited exchange rates', async () => {
  const fx = { currency: 'EUR', rate: 90, url: 'https://fx.example.org/rates' }
  const visa = { amount: 0, unit: 'adult', currency: 'EUR', note: 'Exempt for this stay', url: 'https://immigration.example.gov.al/entry' }
  const estimates = {
    flight: { amount: 60000, unit: 'adult', currency: 'INR', note: 'Seasonal return fare', url: flight.url },
    hotel: { amount: 40, unit: 'roomNight', currency: 'EUR', note: 'Standard room', url: hotel.url },
    food: { amount: 1200, unit: 'adultDay', currency: 'INR', note: 'Average daily meals', url: link.url },
    transit: { amount: 100, unit: 'adultDay', currency: 'INR', note:'Metro pass', url:link.url },
    transfer: { amount: 10, unit: 'adultOneWay', currency: 'EUR', note: 'Airport bus', url: link.url },
    visa
  }
  const sources = [link, { url: flight.url }, { url: hotel.url }, { url: fx.url }, { url: visa.url }]
  const data = { costs: estimates, fx, sources: [link.url], weather: 'Wet season.', transfers: 'Airport bus.' }
  const responses = [
    await run([sourced(data, sources)], prices),
    (await run([sourced({ destinations: [{ ...destinations[0], ...data }, ...destinations.slice(1)] }, sources)])).destinations[0],
    (await run([sourced({ destinations: [{ ...destinations[0], ...data }] }, sources)],
      { ...trip, mode: 'country', country: 'Albania' })).destinations[0]
  ]
  for (const response of responses) {
    const { costs, weather, transfers, sources: links } = response
    assert.equal(weather, data.weather)
    assert.equal(transfers, data.transfers)
    assert.equal(costs.flight.total, 120000)
    assert.equal(costs.hotel.total, 21600)
    assert.equal(costs.food.total, 16800)
    assert.equal(costs.transfer.total, 3600)
    assert.equal(costs.transit.total, 1400)
    assert.equal(costs.visa.total, 0)
    assert.ok(Object.values(costs).every(c => c.estimated && c.note && links.some(s => s.url === c.url)))
    assert.ok(links.some(s => s.url === fx.url))
    assert.deepEqual(response.quotes, [])
  }
})

test('omits costs with unsupported units, providers, amounts, currencies, or visa eligibility', async () => {
  const rate = { amount: 10, unit: 'adult', currency: 'INR', note: 'Sampled fee', url: link.url }
  const entry = { url: 'https://immigration.example.gov.al/entry' }
  const costs = {
    flight: rate, hotel: { ...rate, url: hotel.url }, visa: rate, food: { ...rate, amount: -10, unit: 'adultDay' },
    transfer: { ...rate, currency: 'EUR', unit: 'groupOneWay' }
  }
  const invalid = await run([sourced({ costs }, [link, { url: hotel.url }])], prices)
  assert.deepEqual(invalid.costs, {})
  const unsupported = await run([sourced({ costs: { visa: { ...rate, url: entry.url } }, visaUrl: entry.url, visa: 'Visa-free.' },
    [entry])], { ...prices, residence: '' })
  assert.deepEqual(unsupported.costs, {})
  assert.match(unsupported.visa, /Confirm entry/)
})

test('itinerary spans all selected dates and preserves only cited sources and safe fields', async () => {
  const body = { ...trip, mode: 'itinerary', end: '2090-02-02', destination }
  const first = { date: body.start, title: 'Arrival', activities: ['Walk to the market'], places: ['Central square'], sources: [link.url] }
  const last = { ...first, date: body.end, title: 'Departure', secret: true }
  const days = [first, last]
  const data = await run([sourced({ days, note: 'Take the bus' }, [link])], body)
  assert.equal(data.days[1].end, body.end)
  assert.equal(data.days[1].secret, undefined)
  assert.deepEqual(data.sources, [link])
  const airportDay = { ...last, places: [], activities: ['Return to the airport'] }
  const travelDays = await run([sourced({ days: [first, airportDay] }, [link])], body)
  assert.deepEqual(travelDays.days[1].places, [])
  for (const bad of [[first], [first, first], [last, first], [{ ...first, end: body.end }]]) {
    await assert.rejects(run([sourced({ days: bad }, [link])], body), fails(502))
  }
  const ranges = [{ ...first, end: '2090-02-08' }, { ...last, date: '2090-02-09', end: '2090-02-14' }]
  const grouped = await run([sourced({ days: ranges }, [link])], { ...body, end: '2090-02-14' })
  assert.equal(grouped.days[1].end, '2090-02-14')
})

test('accepts completed discoveries using many streamed searches and late citations', async () => {
  const searches = Array.from({ length: 12 }, (_, i) => search('ws'+i, i === 11 ? [link] : []))
  const events = searches.flatMap(item => [
    { type: 'response.web_search_call.in_progress', item_id: item.id },
    { type: 'response.web_search_call.completed', item_id: item.id },
    { type: 'response.output_item.done', item }
  ])
  const done = completed(json, [])
  done.response.output.shift()
  assert.equal((await run([...events, done])).destinations.length, 3)
  done.response.output.unshift(...searches)
  assert.equal((await run([done])).destinations.length, 3)
  searches.at(-1).status = 'failed'
  await assert.rejects(run([done]), fails(502, /citation/))
})

test('valid research is independent of response token counts and visible text size', async () => {
  const long = JSON.stringify({destinations, extra: 'à'.repeat(12_000)})
  const delta = { type: 'response.output_text.delta', delta: long }
  for (const usage of [null, { output_tokens: 32000 }]) {
    assert.equal((await run([delta, completed(long, undefined, { usage })])).destinations.length, 3)
  }
  await assert.rejects(run([completed('x'.repeat(12001))]), fails(502, /complete plan/))
})

test('ChatGPT rate limits pass only a safe delay, and never trigger automatic retries', async () => {
  let calls = 0
  for (const retry of ['270', 'secret', '12.2', '-1', '1e3', '9'.repeat(22), null]) {
    const headers = retry === null ? {} : { 'Retry-After': retry }
    await assert.rejects(research({}, trip, undefined, () => {
      calls++
      return Response.json({ error: { message: 'secret' } }, {status:429, headers})
    }), e => fails(429, /ChatGPT/)(e) && e.retryAfter === (retry==='270' ? 270 : undefined) &&
      !e.publicMessage.includes('secret'))
  }
  assert.equal(calls, 7)
  const error = { code:'subscription_sharing_usage_limit_exceeded', message:'private data' }
  const response = stream([{ type:'response.failed', response:{error} }])
  response.headers.set('Retry-After', new Date(Date.now()+120_000).toUTCString())
  await assert.rejects(research({},trip,undefined,()=>response), e =>
    fails(429,/ChatGPT usage/)(e) && Number.isInteger(e.retryAfter) && e.retryAfter >= 118 &&
    e.retryAfter <= 120 && !e.publicMessage.includes('private'))
})

test('never accepts partial output, leaks upstream diagnostics, or retries a failed response', async () => {
  await assert.rejects(run([{ type: 'response.output_text.delta', delta: 'Unfinished' }]), fails(502))
  await assert.rejects(run([{ type: 'response.incomplete' }]), fails(502))
  await assert.rejects(run([{ type: 'response.failed', response: {
    error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'private' }
  } }]), fails(429, /Manage usage/))
  let sent = 0
  await assert.rejects(research({}, trip, undefined, () => {
    sent++
    return Response.json({ error: { message: 'private' } }, { status: 403 })
  }), e => e.status === 403 && !e.publicMessage.includes('private'))
  assert.equal(sent, 1)
  await assert.rejects(research({}, trip, AbortSignal.abort(), () => { sent++ }), fails(504))
  assert.equal(sent, 1)
})

test('requires a complete terminal response even when every output item has finished', async () => {
  const action = { type: 'response.output_item.done', item: search('ws1', [link]) }
  const message = { type: 'response.output_item.done', item: completed().response.output[1] }
  const text = { type: 'response.output_text.done', item_id: 'msg', content_index: 0, text: json }
  const terminal = { type: 'response.completed', response: { status: 'completed', usage: { output_tokens: 1000 } } }
  for (const event of [message, text]) {
    assert.deepEqual((await run([action, event, terminal])).sources, [link])
    await assert.rejects(run([action, event]), fails(502, /connection closed/))
    await assert.rejects(run([action, event, { ...terminal, response: {} }]), fails(502, /incomplete/))
    await assert.rejects(run([action, event, { ...terminal, response: { status: 'incomplete' } }]), fails(502, /incomplete/))
  }
  const delta = { type: 'response.output_text.delta', delta: json }
  await assert.rejects(run([action, delta, terminal]), fails(502, /readable travel plan/))
  await assert.rejects(run([action, { ...text, text: 'a'.repeat(12001) }, terminal]), fails(502,/complete plan/))
})

test('reads SSE event names and the last frame even when the trailing blank line is missing', async () => {
  const { response } = completed()
  const data = 'event: ping\ndata: keepalive\n\nevent: response.completed\ndata: ' + JSON.stringify({ response })
  const result = await research({}, trip, undefined, () => new Response(data, {
    headers: { 'Content-Type': 'Text/Event-Stream; charset=utf-8' }
  }))
  assert.deepEqual(result.sources, [link])
})

test('distinguishes interruption causes without returning upstream text or credentials', async () => {
  const wire = (body, type = 'text/event-stream') => research({}, trip, undefined, () =>
    new Response(body, { headers: { 'Content-Type': type } }))
  await assert.rejects(wire('data: [DONE]\n\n'), fails(502, /connection closed/))
  await assert.rejects(wire('data: unparseable private data\n\n'), fails(502, /stream event/))
  await assert.rejects(wire('private', 'text/html'), fails(502, /research stream/))
  await assert.rejects(wire(' '.repeat(2000001)), fails(502, /too large/))
  await assert.rejects(run([{ type: 'response.web_search_call.in_progress' }]), fails(502, /connection closed/))
  await assert.rejects(run([{ type: 'response.incomplete' }]), fails(502, /incomplete/))
  const incomplete = reason => run([{ type: 'response.incomplete', response: { incomplete_details: { reason } } }])
  await assert.rejects(incomplete('content_filter'), fails(422, /filtered/))
  await assert.rejects(incomplete('max_output_tokens'), fails(422, /output limit/))
  await assert.rejects(research({}, trip, AbortSignal.abort(new DOMException('private', 'TimeoutError'))), fails(504, /timed out/))
  await assert.rejects(research({}, trip, AbortSignal.abort()), fails(504, /cancelled/))
  const serverError = { code: 'subscription_sharing_unsupported_capability', param: 'tools[0]', message: 'private' }
  await assert.rejects(research({}, trip, undefined, () => Response.json({ error: serverError }, { status: 400 })),
    e => fails(400, /web search settings/)(e) && !e.publicMessage.includes('private'))
  await assert.rejects(run([{ type: 'response.failed', response: { error: {
    code: 'subscription_sharing_usage_unavailable', message: 'private'
  } } }]), fails(503, /check your usage/))
})


test('anonymous progress notices never count as evidence or limit valid searches', async () => {
  const notices = Array(10).fill({type:'response.web_search_call.in_progress'})
  assert.equal((await run([...notices,completed()])).destinations.length,3)
  const invalid=completed()
  invalid.response.output.shift()
  await assert.rejects(run([...notices,invalid]),fails(502,/citation/))
})

test('uses actual event framing for generic responses, keeping completion and citation checks',async()=>{
 const success=completed()
 const incoming=(wire,media)=>research({},trip,undefined,()=>new Response(wire,{headers:media?{'content-type':media}:undefined}))
 for(const media of ['text/plain','application/json','application/octet-stream','']){
  assert.equal((await incoming('data: '+JSON.stringify(success)+'\n\n',media)).destinations.length,3)
  await assert.rejects(incoming('data: {"type":"response.created"}\n\n',media),fails(502,/closed/))
 }
 const complete={object:'response',...success.response}
 assert.equal((await incoming(JSON.stringify(complete),'application/json')).destinations.length,3)
 await assert.rejects(incoming(json,'application/json'),fails(502,/research stream/))
 await assert.rejects(incoming(JSON.stringify({...complete,status:'incomplete'}),'application/json'),fails(502,/incomplete/))
 await assert.rejects(incoming(JSON.stringify({...complete,output:complete.output.slice(1)}),'application/json'),fails(502,/citation/))
 assert.equal((await incoming(JSON.stringify({...complete,usage:{output_tokens:4001}}),'application/json')).destinations.length,3)
 const ndjson=JSON.stringify({type:'response.created'})+'\n'+JSON.stringify(success)
 assert.equal((await incoming(ndjson,'application/x-ndjson')).destinations.length,3)
 await assert.rejects(incoming(JSON.stringify({error:{code:'subscription_sharing_usage_limit_exceeded'}}),'application/json'),fails(429))
 await assert.rejects(incoming('<html>private</html>','text/plain'),fails(502,/research stream/))
})

test('Google Travel requires a hotel query and independent evidence for a matching group total', async () => {
  const { providerLinks } = await import('./provider-links.mjs')
  const { url } = providerLinks({ ...trip, city: destination.name, country: destination.country, destination: destination.id })
    .find(provider => provider.name === 'Google Hotels')
  const check = (href, title = stayPage.title) => run([sourced({
    quotes: [{ ...hotel, url: href }],
    costs: { hotel: { amount: 3500, currency: 'INR', unit: 'roomNight', note: 'Standard room', url: href } }
  }, [{ url: href, title }])], prices)
  const result = await check(url)
  assert.deepEqual(result.quotes.map(q => [q.provider, q.total]), [['Google Hotels', 22000]])
  assert.equal(result.costs.hotel.total, 21000)
  assert.equal(result.costs.hotel.estimated, true)
  assert.deepEqual((await check(url, 'Hotels in Tirana')).quotes, [])
  for (const bad of [
    url.replace('Hotels+in', 'Flights+to'), url.replace('Hotels+in', 'Things+to+do+in'),
    url + '&q=Flights', url.replace('google.com', 'google.com.example.org'), url.replace('/search?', '/search-extra?')
  ]) {
    const invalid = await check(bad)
    assert.deepEqual(invalid.quotes, [])
    assert.deepEqual(invalid.costs, {})
  }
  for (const [key, value] of Object.entries({ checkin: trip.end, checkout: trip.start, rooms: 2, adults: 3, curr: 'USD' })) {
    const wrong = new URL(url)
    wrong.searchParams.set(key, value)
    assert.deepEqual((await check(wrong.href)).quotes, [])
  }
})

test('converts each currency with its own cited rate and rounds only after scaling to the whole group', async () => {
  const inr = { currency: 'INR', rate: 0.04371, url: 'https://fx.example.org/inr-aed' }
  const usd = { currency: 'USD', rate: 3.6725, url: 'https://fx.example.org/usd-aed' }
  const costs = {
    flight: { amount: 4567.93, currency: 'INR', unit: 'adult', note: 'Return fare', url: flight.url },
    hotel: { amount: 37.20, currency: 'USD', unit: 'roomNight', note: 'Standard room', url: hotel.url },
    food: { amount: 28, currency: 'AED', unit: 'adultDay', note: 'Daily meals', url: link.url }
  }
  const check = fx => run([sourced({ costs, fx }, [farePage, stayPage, link, inr, usd])], { ...prices, currency: 'AED' })
  const result = await check([usd, inr])
  assert.equal(result.costs.flight.total, 399.33)
  assert.equal(result.costs.hotel.total, 819.70)
  assert.equal(result.costs.food.total, 392)
  assert.deepEqual(new Set(result.sources.map(s => s.url)), new Set([flight.url, hotel.url, link.url, inr.url, usd.url]))
  for (const invalid of [null, { ...usd, rate: 0 }, { ...usd, rate: '3.67' },
    { ...usd, url: hotel.url }, { ...usd, url: 'https://fx.example.org/missing' }]) {
    const partial = await check([inr, invalid])
    assert.equal(partial.costs.hotel, undefined)
    assert.deepEqual(partial.costs.flight, result.costs.flight)
    assert.deepEqual(partial.costs.food, result.costs.food)
  }
})

test('travel guide keeps longer guidance, cleans dangling citations and only links cited government pages', async () => {
  const entry = { title: 'Government guidance', url: 'https://immigration.example.gov.al/entry' }
  const routes = 'Check the departure terminal and allow time to transfer. '.repeat(6).trim()
  const info = { visaUrl: entry.url, visa: null, weather: 'Mild in winter. (' + link.url + ')',
    transfers: routes+' ([read]('+link.url+'))', sources: [link.url] }
  const res = await run([sourced(info, [link,entry])], prices)
  assert.equal(res.weather, 'Mild in winter.')
  assert.equal(res.transfers, routes)
  assert.equal(res.visaUrl, entry.url)
  assert.match(res.visa, /Confirm entry/)
  const missing = await run([sourced({...info, visa: 'No visa.', weather:'Warm. (', transfers:'Taxi USD 50'}, [link])], prices)
  assert.equal(missing.visaUrl, null)
  assert.match(missing.visa, /Confirm entry/)
  assert.equal(missing.weather, 'Warm.')
  assert.equal(missing.transfers, '')
})

test('a change from CCU to DXB recomputes geographic leads and ranks equally strong picks by actual distance', async () => {
  const event = sourced({ destinations: destinations.map(d => ({ ...d, fit: 'strong' })) }, [link])
  const inputs = []
  async function plan(origin) {
    return research({}, { ...trip, origin, originName: 'stale city' }, undefined, (_, sent) => {
      inputs.push(JSON.parse(sent.input))
      assert.match(sent.instructions, /distinct countries/)
      assert.match(sent.instructions, /origin/)
      assert.match(sent.instructions, /itinerary/)
      return stream([event])
    })
  }
  const kolkata = await plan('CCU')
  const dubai = await plan('DXB')
  assert.equal(inputs.length, 2)
  assert.deepEqual(inputs.map(t => t.originName), ['Kolkata', 'Dubai'])
  assert.notDeepEqual(inputs[0].geography.leads, inputs[1].geography.leads)
  for (const input of inputs) {
    const leads = input.geography.leads
    assert.ok(new Set(leads.map(l => l.bearing)).size >= 3)
    assert.ok(leads.every(l => l.km >= 0 && !l.price && !l.flights))
  }
  assert.equal(kolkata.destinations[0].id, 'KTM')
  assert.equal(dubai.destinations[0].id, 'TBS')
  assert.match(kolkata.destinations[0].routeReason, /Kolkata/)
  assert.match(dubai.destinations[0].routeReason, /Dubai/)
  assert.ok(kolkata.destinations[0].distanceKm > 600 && kolkata.destinations[0].distanceKm < 700)
  const ranked = await run([sourced({ destinations: destinations.map((d, i) => ({ ...d,
    fit: i === 0 ? 'strong' : 'good', routeReason: 'A longer trip with time for a stopover.' })) }, [link])])
  assert.equal(ranked.destinations[0].id, 'TIA', 'a stronger fit can outweigh distance')
  assert.match(ranked.destinations[0].routeReason, /stopover/)
})

test('fresh-country mode excludes repeated countries, aliases, and airports with no silent fallback', async () => {
  const more = { ...destinations[0], id: 'SZX', country: 'ALBANIA', name: 'Another city' }
  const event = sourced({ destinations: [...destinations, more] }, [link])
  const recentDestinations = [{ country: 'AL', id: 'AAA' }, { country: 'Other', id: 'TBS' }]
  const body = { ...trip, recentDestinations }
  const normal = await run([event], body)
  assert.equal(normal.destinations[0].id, 'KTM')
  assert.equal(normal.destinations.length, 3, 'normal discovery keeps matching countries even after previous searches')
  const fresh = await run([event], { ...body, alternatives: true })
  assert.deepEqual(fresh.destinations.map(d => d.id), ['KTM'])
  assert.equal((await run([event])).destinations.length, 3)
  await assert.rejects(run([event], { ...body, alternatives: true, recentDestinations: [...recentDestinations,
    { country: 'Nepal', id: 'KTM' }] }), fails(502, /recent/))
  const scoped = await run([event], { ...body, mode: 'country', country: 'Albania', alternatives: true })
  assert.deepEqual(scoped.destinations.map(d => d.id), ['TIA', 'SZX'])
  for (const bad of [[null], [{id:'A', country:'Nepal'}], [{id:'KTM', country:'<oops>'}],
    Array(25).fill({id:'KTM', country:'Nepal'})]) {
    await assert.rejects(run([event], { ...trip, recentDestinations: bad }), fails(400))
  }
})

test('personal travel context is opt-in only and history is reduced to country and gateway', async () => {
  const personalContext = 'I enjoy coastal walks and local dance.'
  for (const consent of [undefined, true, false, 'true', 1]) {
    const data = await research({}, { ...trip, usePersonalContext: consent, personalContext,
      recentDestinations: [{ ...destination, notes: 'secret history' }] }, undefined, (_, query) => {
      const input = JSON.parse(query.input)
      assert.equal(input.personalContext, consent === true ? personalContext : undefined)
      assert.deepEqual(input.recentDestinations, [{ id: 'TIA', country: 'Albania' }])
      assert.doesNotMatch(query.input, /secret history/)
      assert.doesNotMatch(query.instructions, /coastal walks/)
      return stream([completed()])
    })
    assert.doesNotMatch(JSON.stringify(data), /coastal walks/)
  }
  await assert.rejects(run([completed()], { ...trip, usePersonalContext: true, personalContext: 'a'.repeat(1501) }), fails(400))
})

test('one request supplies every discovery itinerary and maintains selected dates for all manual trips', async () => {
  const itinerary = [
    ['Central square', 'Look for the morning stalls near the square.'],
    ['Museum', 'Explore the first-floor exhibition and stop by the café.'],
    ['Riverside path', 'Walk beside the river to the old bridge.']
  ]
  function covers(item, start, end) {
    let cursor = Date.parse(start)
    assert.equal(item.planKind, 'itinerary')
    assert.equal(item.days[0].date, start)
    assert.equal(item.days.at(-1).end, end)
    assert.ok(item.days.some(d => d.places.includes('Central square')))
    for (const block of item.days) {
      assert.equal(Date.parse(block.date), cursor)
      assert.ok(Date.parse(block.end) >= cursor)
      cursor = Date.parse(block.end) + 86400000
    }
    assert.equal(cursor, Date.parse(end) + 86400000)
  }
  const cities = destinations.map(d => ({ ...d, itinerary }))
  let calls = 0
  const result = await research({}, trip, undefined, () => {
    calls++
    return stream([sourced({ destinations: cities }, [link])])
  })
  assert.equal(calls, 1)
  assert.equal(result.destinations.length, 3)
  result.destinations.forEach(item => covers(item, item.start, item.end))
  for (const nights of [1, 2, 7, 14, 31, 366]) {
    const start = '2091-12-20'
    const end = new Date(Date.parse(start) + nights * 86400000).toISOString().slice(0, 10)
    const item = await run([sourced({ itinerary, sources: [link.url] }, [link])], { ...prices, start, end })
    covers(item, start, end)
    assert.match(item.days.at(-1).activities[0], /CCU/)
  }
})

test('partial, uncited and malformed stop lists yield an explicitly labelled outline without invented stops', async () => {
  const unverified = { itinerary: [['Invented place', 'Invented plan.']], sources: [] }
  const skip = await run([sourced(unverified, [link])], prices)
  assert.equal(skip.planKind, 'outline')
  assert.doesNotMatch(JSON.stringify(skip.days), /Invented/)
  const bad = { itinerary: [null, "not a stage", ['<attack>', 'a'], ['place', 'Pay USD 200']], sights: ['Central square'], sources: [link.url] }
  const fallback = await run([sourced(bad, [link])], prices)
  assert.equal(fallback.planKind, 'outline')
  assert.match(JSON.stringify(fallback.days), /Central square/)
  assert.doesNotMatch(JSON.stringify(fallback.days), /attack|200/)
})

test('a focused visa check sends the exact dates, both countries and a source lead, without unrelated tastes', async () => {
  const body = { ...prices, mode: 'entry', start: '2090-12-20', end: '2091-01-20', destination:
    { id: 'CMB', name: 'Colombo', country: 'Sri Lanka', lat: 6.9, lng: 79.8 } }
  const authority = { url: 'https://www.immigration.gov.lk/pages_e.php?id=14' }
  const visa = 'Check with the immigration authority before departure.'
  const amount = { amount: 18, currency: 'EUR', unit: 'adult', note: 'Processing only', url: authority.url }
  const event = sourced({ visa, visaUrl: authority.url, sources: [authority.url, link.url], costs: { visa: amount,
    food: { ...amount, currency: 'INR', unit: 'adultDay' } } }, [authority, link])
  let calls = 0
  const result = await research({}, body, undefined, (_, sent) => {
    calls++
    const input = JSON.parse(sent.input)
    assert.equal(input.destination.id, 'CMB')
    assert.equal(input.passport, 'India')
    assert.equal(input.residence, 'UAE')
    assert.equal(input.calendarDays, 32)
    assert.equal(input.nights, 31)
    assert.equal(input.flexDays, 0)
    assert.match(input.authorityHint, /gov\.lk/)
    assert.match(sent.instructions, /Research entry only/)
    assert.doesNotMatch(sent.input, /Slow|Comfortable|Cruises|Quiet rooms/)
    return stream([event])
  })
  assert.equal(calls, 1)
  assert.equal(result.visaUrl, authority.url)
  assert.equal(result.visa, visa)
  assert.equal(result.entryStatus, 'sourced')
  assert.equal(result.visaFee.amount, 18)
  assert.equal(result.visaFee.currency, 'EUR')
  assert.deepEqual(result.costs, {}, 'foreign fee has no associated FX evidence')
  assert.deepEqual(result.sources.map(s => s.url), [authority.url])
  assert.equal(result.days, undefined)
  const cited = await run([sourced({ visa, sources: [authority.url] }, [authority])], body)
  assert.equal(cited.visaUrl, authority.url)
  assert.equal(cited.entryStatus, 'sourced')
  const uncited = await run([sourced({ visa, sources: [] }, [authority])], body)
  assert.equal(uncited.visaUrl, null)
  assert.equal(uncited.entryStatus, 'check')
  const localFee = await run([event], { ...body, currency:'EUR' })
  assert.equal(localFee.costs.visa.total, 36)
  for (const patch of [{ residence: '' }, { passport: null }, { destination: null }]) {
    await assert.rejects(run([event], { ...body, ...patch }), fails(400))
  }
})

test('a visa needs official evidence for this destination and a matching trip, never sign-in alone', async () => {
  const entry = { ...prices, mode: 'entry' }
  for (const url of ['https://www.gov.uk/foreign-travel-advice', 'https://www.fakegov.al/', 'https://tourism.example.org/']) {
    const data = { visaUrl: url, visa: 'Unsupported permission.', costs: {visa:
      { amount: 0, currency:'INR', unit:'adult', note:'Unsupported', url }} }
    const res = await run([sourced(data, [{url}])], entry)
    assert.equal(res.visaUrl, null)
    assert.equal(res.visaFee, null)
    assert.equal(res.entryStatus, 'check')
    assert.doesNotMatch(res.visa, /Unsupported/)
    assert.match(res.visa, /7 calendar days/)
    assert.deepEqual(res.costs, {})
  }
  const eu = 'https://home-affairs.ec.europa.eu/policies/schengen/schengen-visas/applying-schengen-visa_en'
  const guided = await run([sourced({ visaUrl: eu, visa:'Check eligibility first.' }, [{ url:eu }])],
    { ...entry, destination:{ id:'ATH', name:'Athens', country:'Greece', lat:38, lng:23.7 } })
  assert.equal(guided.entryStatus, 'sourced')
  const profile = await run([sourced({ visaUrl: eu, visa:'Check eligibility first.' }, [{url:eu}])],
    { ...prices, passport:'' })
  assert.equal(profile.entryStatus, 'profile')
  for (const patch of [{ origin:'DXB' }, { country:'Germany' }, { id:'TBS' }, {start:'2090-02-03'}]) {
    for (const body of [entry, prices]) await assert.rejects(run([sourced(patch, [link])], body), fails(502))
  }
})

const longTrip = {...trip, start:'2090-02-01', end:'2090-03-01', currency:'USD', flex:0}
const regionalGuide = {title:'Local tourism office', url:'https://visitors.example.org/guide'}
const train = {title:'Local transport operator', url:'https://rail.example.org/fares'}
const conversion = {title:'FX', url:'https://rates.example.org/convert'}
const hotelPages = ['north','coast','south'].map(city=>({title:'Stay in '+city,url:'https://www.agoda.com/'+city}))
const routeLinks = [regionalGuide, train, conversion, ...hotelPages]
function regionalPick() {
  const travel = (minutes,amount) => ({mode:'Train',minutes,url:train.url,fare:{amount,currency:'EUR',unit:'adult'}})
  const bases = [
    ['Hanoi',9,'Old Quarter','Visit the covered market and sample local noodles.'],
    ['Da Nang',9,'Marble Mountains','Take the morning shuttle and walk the lower trail.'],
    ['Ho Chi Minh City',10,'Ben Thanh Market','Explore the flower stalls in the early morning.']
  ].map(([name,nights,place,activity],i)=>({
    name,nights,stops:[[place,activity]],sources:[regionalGuide.url],transfer:travel(i?480:50,10+i),
    hotel:{amount:50+i,unit:'roomNight',currency:'USD',note:'Seasonal price',url:hotelPages[i].url}
  }))
  Object.assign(bases[0],{lat:21.03,lng:105.85})
  Object.assign(bases[1],{lat:190,lng:200})
  return {...destinations[0], id:'HAN',name:'Hanoi',country:'Vietnam',lat:21.03,lng:105.85,
    start:longTrip.start,end:longTrip.end,sources:[regionalGuide.url],fit:'strong',
    route:{returnAirport:'SGN',bases,exit:travel(55,7)},fx:[{currency:'EUR',rate:1.2,url:conversion.url}],
    costs:{flight:{currency:'USD',amount:200,unit:'adult',url:'https://www.wego.com/flights/ccu-han',note:'Return flight'},
      hotel:bases[0].hotel,transfer:{currency:'USD',amount:30,unit:'adultOneWay',url:train.url,note:'One way'}}}
}

test('long discovery invites six distinct countries and ranks documented multi-region routes above a comparable nearby resort',async()=>{
  const vietnam=regionalPick()
  const choices=[['KTM','Nepal'],['CMB','Sri Lanka'],['BKK','Thailand'],['KUL','Malaysia'],['DPS','Indonesia']]
    .map(([id,country])=>({...destinations[0],id,name:country,country,lat:23,lng:88,fit:'strong',start:longTrip.start,end:longTrip.end}))
  let request
  const results=await research({},longTrip,undefined,(_,query)=>{
    request=query
    return stream([sourced({destinations:[...choices,vietnam]},[...routeLinks,link,{url:vietnam.costs.flight.url,title:'Flight'}])])
  })
  const inputs=JSON.parse(request.input)
  assert.match(request.instructions,/six distinct countries/i)
  assert.match(request.instructions,/overland/)
  assert.ok(inputs.geography.regionalOptions.some(option=>option.country==='Vietnam'))
  assert.equal(results.destinations.length,6)
  const pick=results.destinations[0]
  assert.equal(pick.id,'HAN')
  assert.equal(pick.route.returnAirport,'SGN')
  assert.deepEqual(pick.route.bases.map(base=>[base.start,base.end]),[
    ['2090-02-01','2090-02-10'],['2090-02-10','2090-02-19'],['2090-02-19','2090-03-01']
  ])
  assert.equal(pick.route.bases[0].lat,21.03)
  assert.equal(pick.route.bases[1].lat,undefined)
  assert.equal(pick.costs.flight,undefined)
  assert.equal(pick.costs.hotel.total,9*50+9*51+10*52)
  assert.equal(pick.costs.transfer.total,40.8)
  assert.equal(pick.costs.intercity.total,55.2)
  assert.equal(pick.route.bases[1].transfer.fare.currency,'EUR')
  assert.equal(pick.route.bases[1].transfer.fare.total,22)
  assert.equal(pick.days.at(-1).title,'Fly home from SGN')
  assert.match(pick.days.at(-1).activities[0],/CCU/)
  let cursor=Date.parse(longTrip.start)
  for(const row of pick.days){
    assert.equal(Date.parse(row.date),cursor)
    cursor=Date.parse(row.end)+86400000
  }
  assert.equal(cursor,Date.parse(longTrip.end)+86400000)
})

test('one missing transfer or room rate cannot produce a whole-route estimate',async()=>{
  const selected=regionalPick()
  selected.route.bases[1].transfer.url='https://unverified.example.org/train'
  selected.route.bases[1].hotel.url='https://www.agoda.com/unverified'
  const [result]=(await run([sourced({destinations:[selected]},routeLinks)],longTrip)).destinations
  assert.equal(result.route.bases[1].transfer,undefined)
  assert.equal(result.costs.intercity,undefined)
  assert.equal(result.costs.hotel,undefined)
  assert.doesNotMatch(JSON.stringify(result),/unverified/)
  for(const change of [r=>r.bases[0].nights++,r=>r.returnAirport='DXB',r=>r.bases[1].sources=[]]){
    const unsafe=regionalPick()
    change(unsafe.route)
    const [missing]=(await run([sourced({destinations:[unsafe]},routeLinks)],longTrip)).destinations
    assert.equal(missing.route,undefined)
    assert.equal(missing.costs.hotel,undefined)
    assert.equal(missing.costs.transfer,undefined)
  }
})

test('detailed itinerary accepts a cited plan for every day of a month and keeps the overnight schedule',async()=>{
  const target=regionalPick()
  const body={...longTrip,mode:'itinerary',destination:target}
  const days=Array.from({length:29},(_,i)=>({
    date:new Date(Date.parse(longTrip.start)+i*86400000).toISOString().slice(0,10),
    title:'Local walk',activities:['Explore the market and walk the waterfront.'],places:['Market'],sources:[regionalGuide.url]
  }))
  const plan=await research({},body,undefined,(_,query)=>{
    const input=JSON.parse(query.input)
    assert.equal(input.route.returnAirport,'SGN')
    assert.deepEqual(input.route.bases[0],{name:'Hanoi',nights:9,start:'2090-02-01',end:'2090-02-10'})
    assert.doesNotMatch(query.input,/Seasonal price|rail\.example|agoda\.com|Old Quarter/)
    return stream([sourced({days},routeLinks)])
  })
  assert.equal(plan.days.length,29)
  assert.equal(plan.days[9].base,'Da Nang')
  assert.equal(plan.days.at(-1).base,'Ho Chi Minh City')
  const grouped=[{...days[0],end:days[1].date},...days.slice(2)]
  await assert.rejects(run([sourced({days:grouped},routeLinks)],body),fails(502))
  target.route.bases[0].nights=32
  await assert.rejects(run([],body),fails(400))
})

test('a month can be tailored to weekly stays, a slower route, or a single base',async()=>{
 const item=regionalPick()
 const one={...item,id:'KUL',country:'Malaysia',name:'Kuala Lumpur',route:{
  returnAirport:'KUL',bases:[{...item.route.bases[0],name:'Kuala Lumpur',nights:28}]
 }}
 for(const routeStyle of ['weekly','slow','one']){
  let sent
  const result=await research({}, {...longTrip,routeStyle},undefined,(_,query)=>{
   sent=query
   return stream([sourced({destinations:[one,item]},[...routeLinks,link])])
  })
  assert.equal(JSON.parse(sent.input).routeStyle,routeStyle)
  assert.equal(result.destinations[0].id,routeStyle==='one'?'KUL':'HAN')
 }
 await assert.rejects(run([completed()],{...longTrip,routeStyle:'unknown'}),fails(400))
})
