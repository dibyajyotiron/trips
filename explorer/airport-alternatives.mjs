// Airport choices come from Google Flights' published “Popular airports near”
// section. A guide lookup includes only a city slug from Trips' airport index.
// Never use search text, dates, profile data or a caller-supplied URL.
import { airports } from './ui/gateways.mjs'
import { googlePageRequest } from './google-transport.mjs'

const slug = name => name.normalize('NFKD').replace(/\p{Mark}/gu,'')
  .toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
const cities = new Map(airports.map(({id,name,country})=>{
  // The index also contains secondary terminals named after their city,
  // e.g. London Gatwick. Only the directory can add other airports.
  const city = airports.find(a=>a.country===country && name.startsWith(a.name+' '))?.name || name
  return [id,slug(city)]
}))

// Dated fallback for regions where Google omits this section from its public
// city pages. Google Flights, retrieved 2026-12-16, airport codes only, in
// published order. Source per key: https://www.google.com/travel/flights/
// flights-to-<key>.html or the corresponding flights-from-<key>.html guide.
// Never use a row for another city or if it omits the requested airport.
const guideSnapshot = new Map(Object.entries({
  'abu-dhabi':'AUH DXB FJR SHJ',
  'bangkok':'BKK DMK UTP HHQ',
  'bengaluru':'BLR MAA MYQ SXV',
  'chennai':'MAA TIR PNY',
  'delhi':'DEL DXN HDO JAI',
  'dubai':'DXB SHJ AUH FJR',
  'hyderabad':'HYD IXX',
  'istanbul':'SAW IST YEI TEQ',
  'kolkata':'CCU RDP',
  'kuala-lumpur':'KUL SZB JHB IPH',
  'london':'LHR STN LGW LTN',
  'los-angeles':'LAX BUR TIJ SAN',
  'milan':'MXP LIN BGY TRN',
  'mumbai':'BOM NMI PNQ ISK',
  'new-york':'JFK LGA EWR SWF',
  'paris':'CDG ORY BVA CRL',
  'san-francisco':'SFO OAK SMF SJC',
  'sharjah':'DXB SHJ AUH FJR',
  'singapore':'SIN JHB KUL XSP',
  'tokyo':'HND NRT SDJ NGO'
}).map(([city,codes])=>[city,codes.split(' ')]))

const caches = new WeakMap()
const ttl = 6*3600_000
const retryDelay = 5*60_000
const maxEntries = 96
const maxBytes = 6_000_000

function parseGuide(html,city) {
  // Read only the bounded airport list. Other sections can mention entirely
  // unrelated airports, including in route advertising and FAQ snippets.
  const heading = /<h2\b[^>]{0,600}>\s*Popular airports near ([^<]{1,100})<\/h2>/.exec(html)
  if (!heading || !slug(heading[1])) return []
  const title = slug(heading[1])
  if (title!==city && !title.endsWith('-'+city) && !city.startsWith(title+'-')) return []
  const start = heading.index+heading[0].length
  const block = html.slice(start,start+48_000).split(/<h[12]\b|<\/section>|<script\b|<\/ul>/i,1)[0]
  const codes = [...block.matchAll(/<span\b[^>]{0,256}>\(([A-Z]{3})\)<\/span>/g)].map(m=>m[1])
  return [...new Set(codes)]
}

async function load(city,client,cache,signal) {
  const url = 'https://www.google.com/travel/flights/flights-to-'+city+'.html'
  const res = await client(url,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    cache:'no-store',headers:{accept:'text/html'}})
  if (res.status===429 || res.status===503) {
    const v=res.headers.get('retry-after') || ''
    const until=/^\d+$/.test(v) ? Date.now()+Number(v)*1000 : Date.parse(v)
    cache.paused = Math.max(cache.paused,Date.now()+60_000,Number.isFinite(until)?until:0)
  }
  if (res.status!==200 || res.redirected || !/^text\/html\b/i.test(res.headers.get('content-type')||'') ||
      Number(res.headers.get('content-length'))>maxBytes) {
    await res.body?.cancel()
    return []
  }
  const decoder = new TextDecoder()
  let html='',size=0
  for await(const part of res.body){
    size+=part.byteLength
    if(size>maxBytes)return []
    html+=decoder.decode(part,{stream:true})
  }
  return parseGuide(html+decoder.decode(),city)
}

// Flexible-date scans share one request per unique guide. Keep the requested
// route out of the cache. One cancelled scan cannot cancel another's lookup.
function guide(city,client,signal) {
  signal?.throwIfAborted()
  if(!caches.has(client))caches.set(client,{entries:new Map(),paused:0})
  const cache=caches.get(client), entries=cache.entries
  let entry=entries.get(city)
  if(!entry || entry.until<=Date.now()){
    if(cache.paused>Date.now())return []
    if(entries.size>=maxEntries){
      const idle=[...entries].find(([,v])=>!v.waiting)
      if(!idle)return []
      entries.delete(idle[0])
    }
    const controller=new AbortController()
    const stop=AbortSignal.any([controller.signal,AbortSignal.timeout(6000)])
    entry={controller,waiting:0,until:Infinity}
    entries.set(city,entry)
    entry.promise=load(city,client,cache,stop).catch(()=>[]).then(codes=>{
      entry.until=Date.now()+(codes.length?ttl:retryDelay)
      return codes
    })
  }
  entry.waiting++
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason)
    signal?.addEventListener('abort',abort,{once:true})
    entry.promise.then(codes=>{
      signal?.removeEventListener('abort',abort)
      resolve(codes)
    })
  }).finally(()=>{
    if(--entry.waiting===0 && entry.until===Infinity){
      entries.delete(city)
      entry.controller.abort()
    }
  })
}

export async function resolveAirports(trip,{signal,fetchImpl=googlePageRequest}={}){
  signal?.throwIfAborted()
  const side=async(id,enabled,other)=>{
    if(!enabled || trip.tripType==='multi')return {codes:[id]}
    const city=cities.get(id)
    if(!city)return {codes:[id],unresolved:id}
    const live=await guide(city,fetchImpl,signal)
    const archived=!live.includes(id)
    const list=archived?guideSnapshot.get(city):live
    if(!list?.includes(id))return {codes:[id],unresolved:id}
    const codes=[id,...list.filter(code=>code!==id && code!==other)].slice(0,5)
    return {codes,...(archived&&{archived:id})}
  }
  const sides=await Promise.all([
    side(trip.origin,trip.nearOrigin,trip.destination),
    side(trip.destination,trip.nearDestination,trip.origin)
  ])
  signal?.throwIfAborted()
  return {origins:sides[0].codes,destinations:sides[1].codes,
    unresolved:sides.map(s=>s.unresolved).filter(Boolean),
    archived:sides.map(s=>s.archived).filter(Boolean)}
}
