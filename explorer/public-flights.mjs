// Accessible from Flights only, on explicit search. No cookie jar, keys or profile.
import { validateFlightTrip } from './providers.mjs'
import { googlePublicFares } from './google-public.mjs'
import { googlePageRequest } from './google-transport.mjs'
import { wegoPublicFares } from './wego-public.mjs'
import { resolveAirports } from './airport-alternatives.mjs'

const sources = {
  google: { name:'Google Flights', run:(trip,options)=>googlePublicFares(trip,{...options,fetchImpl:googlePageRequest}) },
  wego: { name:'Wego', run:wegoPublicFares }
}
function reject() {
  const publicMessage = 'Choose a supported flight search and valid dates.'
  throw Object.assign(new Error(publicMessage),{status:400, publicMessage})
}

// Google publishes airport groups per city. Wego accepts a single airport pair
// per query. Give the local queue only the pairs that this provider list permits.
async function airportsFor(trip,signal,resolve){
  const nearby=await resolve(trip,{signal}).catch(()=>{
    signal?.throwIfAborted()
    return {unresolved:[trip.nearOrigin&&trip.origin,trip.nearDestination&&trip.destination].filter(Boolean)}
  })
  const codes=(base,extra)=>[...new Set([base,...(extra||[]).filter(v=>typeof v==='string'&&/^[A-Z]{3}$/.test(v))])].slice(0,5)
  const origins=codes(trip.origin,trip.nearOrigin&&nearby.origins)
  const destinations=codes(trip.destination,trip.nearDestination&&nearby.destinations)
  const alternatives=[]
  // Search the selected origin first, followed by alternate departures.
  for(const origin of origins)for(const destination of destinations)
    if(origin!==destination&&(origin!==trip.origin||destination!==trip.destination))alternatives.push({origin,destination})
  return {origins,destinations,alternatives,unresolved:nearby.unresolved||[],archived:nearby.archived||[]}
}
export async function publicFlightPrices(input, signal, {run, resolve=resolveAirports} = {}) {
  const trip = validateFlightTrip(input)
  const {provider:id, cursor,alternative} = input
  const expanded=!!(trip.nearOrigin||trip.nearDestination)
  if (typeof id !== 'string' || !Object.hasOwn(sources,id) || trip.tripType === 'multi' ||
      (id === 'google' && trip.scan) || (cursor != null && (id !== 'wego' || trip.scan)) ||
      (alternative != null && (!expanded || id!=='wego'||cursor!=null))) reject()
  const source = sources[id]
  const lookup = run ?? source.run
  const nearby=expanded&&!cursor?await airportsFor(trip,signal,resolve):null
  signal?.throwIfAborted()
  // Revalidate every alternative. Never trust a client-supplied airport set.
  const pair=alternative!=null&&nearby?.alternatives.find(v=>v.origin===alternative.origin&&v.destination===alternative.destination)
  if(alternative!=null&&!pair)reject()
  const query=pair?{...trip,...pair}:trip
  const opts={signal,cursor,...(id==='google'&&input.nonstop===true&&{nonstop:true}),
    ...(id==='google'&&nearby&&{origins:nearby.origins,destinations:nearby.destinations})}
  const {quotes=[], note, status, wegoWaitMs, cursor:next, sellers, totalCandidates, searchUrl} = await lookup(query,opts)
  signal?.throwIfAborted()
  const rows = quotes.filter(v => v.sourceType === 'public' && v.provider?.toLowerCase().split(' ')[0] === id)
    .filter(v=>!pair||(v.origin===pair.origin&&v.destination===pair.destination&&v.legs?.[0]?.from===pair.origin&&
      v.legs[0].to===pair.destination&&(trip.tripType==='oneway'||v.legs[1]?.from===pair.destination&&v.legs[1].to===pair.origin)))
    .map(v=>pair?{...v,origin:trip.origin,destination:trip.destination,
      ...(trip.nearOrigin&&pair.origin!==trip.origin&&{nearOrigin:true}),...(trip.nearDestination&&pair.destination!==trip.destination&&{nearDestination:true})}:v)
  const info={id,name:source.name,kind:'flight',status:status || (rows.length?'ok':'empty'),note,...(searchUrl&&{searchUrl})}
  return {quotes:rows, sources:[info], ...(wegoWaitMs && {wegoWaitMs}),
    ...(nearby&&!pair&&{nearby}),...(!pair&&next&&{cursor:next}),...(!pair&&sellers&&{sellers}),
    ...(totalCandidates&&{totalCandidates}), ...(searchUrl&&{searchUrl})}
}
