// Only the flight comparison's explicit "Compare fares" action uses this path.
// No access to a traveller profile, saved key, browser cookies or ChatGPT session.
import { validateFlightTrip } from './providers.mjs'
import { googlePublicFares } from './google-public.mjs'
import { googlePageRequest } from './google-transport.mjs'
import { wegoPublicFares } from './wego-public.mjs'

const sources = {
  google: { name:'Google Flights', run:(trip,options)=>googlePublicFares(trip,{...options,fetchImpl:googlePageRequest}) },
  wego: { name:'Wego', run:wegoPublicFares }
}
function reject() {
  const publicMessage = 'Choose a supported flight search and valid dates.'
  throw Object.assign(new Error(publicMessage),{status:400, publicMessage})
}
export async function publicFlightPrices(input, signal, {run} = {}) {
  const trip = validateFlightTrip(input)
  const {provider:id, cursor} = input
  if (typeof id !== 'string' || !Object.hasOwn(sources,id) || trip.tripType === 'multi' ||
      (id === 'google' && trip.scan) || (cursor != null && (id !== 'wego' || trip.scan))) reject()
  const source = sources[id]
  const lookup = run ?? source.run
  const {quotes=[], note, status, wegoWaitMs, cursor:next, sellers, totalCandidates, searchUrl} = await lookup(trip,{signal,cursor})
  signal?.throwIfAborted()
  const rows = quotes.filter(v => v.sourceType === 'public' && v.provider?.toLowerCase().split(' ')[0] === id)
  return {quotes:rows, sources:[{id,name:source.name,kind:'flight',status:status || (rows.length?'ok':'empty'),note}],
    ...(wegoWaitMs && {wegoWaitMs}), ...(next && {cursor:next}), ...(sellers && {sellers}), ...(totalCandidates && {totalCandidates}), ...(searchUrl && {searchUrl})}
}
