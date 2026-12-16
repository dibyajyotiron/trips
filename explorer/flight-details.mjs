// Keep the itinerary independent of fare conditions. Two sellers can offer
// different bag allowances on the same flight. Never copy opaque provider data.
const clean = s => typeof s === 'string' && s.length <= 80 &&
  !/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|https?:|www\./i.test(s) ? s.trim() : ''
const carrier = x => typeof x === 'string' && /^[A-Z0-9]{2,3}$/.test(x) ? x : ''
const duration = n => Number.isSafeInteger(n) && n > 0 && n <= 10080
const terminal = s => typeof s === 'string' && /^(?:Terminal )?[A-Za-z0-9 -]{1,12}$/i.test(s) ? s.trim() : ''

export function fareBags(cabin, checked) {
  cabin = clean(cabin)
  checked = clean(checked)
  if (cabin || checked) return { ...(cabin && {cabin}), ...(checked && {checked}) }
}

// ISO timestamps represent the airport's wall clock. Preserve it for display.
// Only derive airborne time if both timestamps explicitly include an offset.
export function localTimestamp(input) {
  if (input && typeof input === 'object') {
    const {year, month, day, hour, minute} = input
    if (![year,month,day,hour,minute].every(Number.isInteger)) return
    const pad = n => String(n).padStart(2, '0')
    input = year + '-' + pad(month) + '-' + pad(day) + 'T' + pad(hour) + ':' + pad(minute)
  }
  if (typeof input !== 'string') return
  const match = /^(\d{4}-\d\d-\d\d)[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.exec(input)
  if (match && Number.isFinite(Date.parse(input.replace(' ','T'))) &&
      new Date(match[1]).toISOString().slice(0,10) === match[1]) return match[1] + 'T' + match[2] + ':' + match[3]
}

function elapsed(a,b) {
  if ([a,b].every(s=>typeof s==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(s))) return (Date.parse(b)-Date.parse(a))/60000
}

function segment(row) {
  const from = row.from, to = row.to
  const departure = localTimestamp(row.departure), arrival = localTimestamp(row.arrival)
  if (!departure || !arrival || typeof from!=='string' || typeof to!=='string' ||
      !/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || from === to) return
  const minutes = row.minutes ?? elapsed(row.departure,row.arrival)
  const airline = clean(row.airline), aircraft = clean(row.aircraft), carrierCode = carrier(row.carrierCode)
  const departureTerminal = terminal(row.departureTerminal), arrivalTerminal = terminal(row.arrivalTerminal)
  const flightNumber = clean(row.flightNumber), operatedBy = clean(row.operatedBy)
  return {from,to,departure,arrival, ...(duration(minutes) && {minutes}),
    ...(airline && {airline}), ...(carrierCode && {carrierCode}), ...(aircraft && {aircraft}),
    ...(operatedBy && {operatedBy}), ...(departureTerminal && {departureTerminal}),
    ...(arrivalTerminal && {arrivalTerminal}), ...(flightNumber && {flightNumber})}
}

// Accept complete, ordered segment chains only. We can still show the fare
// itself when a provider does not publish segment schedules or a connection.
export function enrichLeg(leg, rows = [], {code, connections} = {}) {
  if (!leg) return
  const carrierCode = carrier(code) || carrier(rows[0]?.carrierCode)
  const result = {...leg, ...(carrierCode && {carrierCode})}
  if (rows.length && rows.length === leg.stops+1 && rows.length <= 11) {
    const segments = rows.map(segment)
    if (segments.every((s,i) => s && (i===0 ? s.from===leg.from && s.departure===leg.departure :
        segments[i-1].to===s.from && (!leg.via || s.from===leg.via[i-1]))) &&
        segments.at(-1).to===leg.to && segments.at(-1).arrival===leg.arrival) {
      result.segments = segments
      const aircraft = [...new Set(segments.map(s=>s.aircraft).filter(Boolean))]
      if (aircraft.length) result.aircraft = aircraft
      if (segments.length>1) result.via = segments.slice(1).map(s=>s.from)
    }
  }
  if (!leg.stops || result.via?.length !== leg.stops) return result
  const layovers = result.via.map((airport,i) => {
    const stop = connections?.[i]
    if (stop?.airport===airport && duration(stop.minutes)) return {airport,minutes:stop.minutes}
    if (!result.segments) return
    // Subtract only within one airport. Prefer known offsets across DST.
    const minutes = elapsed(rows[i].arrival,rows[i+1].departure) ??
      (Date.parse(result.segments[i+1].departure+'Z') - Date.parse(result.segments[i].arrival+'Z'))/60000
    if (duration(minutes)) return {airport,minutes}
  })
  if (!layovers.every(Boolean)) return result
  const wait = layovers.reduce((n,x)=>n+x.minutes,0)
  if (leg.minutes && (wait>=leg.minutes || (result.segments?.every(s=>s.minutes) &&
      result.segments.reduce((n,s)=>n+s.minutes,wait) !== leg.minutes))) return result
  return {...result,layovers}
}
