// Public, geolocated photos and small supplier previews. No caller-selected
// URLs, trip dates, user credentials or profile fields leave this module.
import { randomBytes } from 'node:crypto'

const MINUTE = 60_000
const agent = 'TripsLocalPlanner/2.0 (https://developers.openai.com/showcase/trips; independent local customization) Node'
const previews = new Map()

// A provider-supplied URL never crosses the app/server boundary. Keep a
// short-lived handle for validated, successfully priced properties only.
export function registerHotelPhoto(provider, raw) {
  if (typeof raw !== 'string' || raw.length > 1850 || /[\s\\]/.test(raw)) return
  let href
  if (provider === 'google' && /^https:\/\/lh[1-6]\.googleusercontent\.com\/(?:proxy|p|gps-cs-s)\/[A-Za-z0-9_=-]+$/.test(raw)) {
    href = raw
  } else if (provider === 'agoda' && /^https?:\/\/(?:pix\d{1,2}\.agoda\.net|pix\d{1,2}\.agoda\.com)\/hotelimages\/(?:\d+\/){1,4}[\w-]+\.jpe?g(?:\?s=\d+x\d+)?$/i.test(raw)) {
    // Affiliate Lite sometimes returns an HTTP URL. Always pin HTTPS.
    href = 'https://' + new URL(raw).host + new URL(raw).pathname + '?s=640x480'
  }
  if (!href) return
  const token = randomBytes(18).toString('base64url')
  previews.set(token, {href, provider, expires:Date.now()+15*MINUTE})
  if (previews.size > 96) previews.delete(previews.keys().next().value)
  return token
}

function place(value) {
  if (typeof value !== 'string' || value.length > 100 || !/\p{L}/u.test(value) ||
      !/^[\p{L}\p{M}\p{N} .,'’()&–-]+$/u.test(value) || /\d{5}|www\.|\.\.|\.com\b/i.test(value)) return ''
  return value.trim().normalize().replace(/ +/g, ' ')
}

function terms(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  if (input.photo != null) {
    const entry = previews.get(input.photo)
    return entry?.expires > Date.now() ? {photo:input.photo} : undefined
  }
  const {kind='place',lat,lng} = input
  if (!['place','country','sight','hotel'].includes(kind)) return
  const country = place(input.country)
  const name = place(input.name) || (kind === 'country' ? country : '')
  if (!name && (kind !== 'hotel' || input.name)) return
  if (kind === 'country') return {kind,name}
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=90 && Math.abs(lng)<=180) {
    // Only a coarse destination point, never a traveller's current position.
    return {kind,name,country,lat:Math.round(lat*100)/100,lng:Math.round(lng*100)/100}
  }
  if (kind !== 'hotel' && kind !== 'sight') return {kind,name,country}
}

const norm = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]/gu,'')
const isPhoto = s => typeof s === 'string' && s.length < 240 && /\.jpe?g$/i.test(s) &&
  !/[|<>\u0000-\u001f]/.test(s) && !/\b(?:logo|flag|locator|coat of arms|map|diagram|seal|banner|collage|montage|icon|screenshot|placeholder)\b/i.test(s.replaceAll('_',' '))
const metadataText = value => typeof value==='string' ? value.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&')
  .replace(/&nbsp;/g,' ').replace(/[\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim() : ''

function queryURL(site, params) {
  return 'https://' + site + '/w/api.php?' + new URLSearchParams({
    action:'query',format:'json',formatversion:'2',maxlag:'5', ...params
  })
}

function nearby(page, q) {
  if (q.lat === undefined) return true
  const coord = page.coordinates?.[0]
  if (!coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lon)) return false
  const rad = Math.PI/180
  const a = Math.sin((coord.lat-q.lat)*rad/2)**2 +
    Math.cos(q.lat*rad)*Math.cos(coord.lat*rad)*Math.sin((coord.lon-q.lng)*rad/2)**2
  return 12742*Math.asin(Math.sqrt(a)) < (q.kind==='hotel' ? 25 : 140)
}

async function candidates(q,json) {
  // Wikivoyage country articles focus on sights rather than emblems. For a
  // venue, validate both the article's identity and its physical location.
  const country = q.kind==='country', hotel = q.kind==='hotel'
  // ChatGPT sometimes returns a pair such as “Hoi An and Da Nang”. Keep
  // the combined article first, then try each real, nearby gateway.
  const names = q.kind==='place' ? [q.name,...q.name.split(/ (?:and|&|–) /i).slice(0,2)] : [q.name]
  const titles = [...new Set(names.flatMap(name=>!country && q.country && q.country!==name
    ? [name,name+', '+q.country] : [name]))]
  const lookup = hotel && !q.name ?
    {generator:'search',gsrnamespace:0,gsrlimit:8,gsrsearch:'intitle:hotel nearcoord:25km,'+q.lat+','+q.lng} :
    {titles:titles.join('|'),redirects:1}
  const pages = await json(queryURL(country?'en.wikivoyage.org':'en.wikipedia.org',{
    ...lookup,prop:country?'images|pageimages':(hotel?'':'images|')+'pageimages|coordinates|description|pageprops',
    ...(!hotel&&{imlimit:50}),...(!country&&{colimit:12,ppprop:'disambiguation'}),
    pilimit:12,piprop:'name',pilicense:'free'
  }))
  const files = new Map()
  for (const page of pages.sort((a,b)=>(a.index||0)-(b.index||0))) {
    if (page?.ns!==0 || !place(page.title) || page.missing || page.pageprops?.disambiguation != null || !nearby(page,q)) continue
    if (hotel) {
      if (!/\b(hotel|resort)\b/i.test(page.description || '') ||
          /\b(former|closed|demolished|defunct|converted|casino fire|attack|bombing|chain|film|historic site|proposed|destroyed|abandoned)\b/i.test(page.description+' '+page.title) ||
          (q.name && norm(page.title)!==norm(q.name))) continue
    }
    const choices = [page.pageimage]
    // City lead images are often a montage or a map. Also consider the
    // cited article's own location-named photos, never a random hotel image.
    if (!hotel) for(const image of page.images||[]){
      const file=image.title?.replace(/^File:/,'')
      if(isPhoto(file)&&(country||norm(file).includes(norm(page.title))))choices.push(file)
    }
    for (const name of choices.filter(isPhoto)) {
      files.set('File:'+name.replaceAll('_',' '),page.title)
      if (files.size===3) return files
    }
  }
  return files
}

function commonsPhoto(page, files) {
  const title = files.get(page.title)
  const info = page.imageinfo?.[0]
  if (!title || !info || info.mime!=='image/jpeg' || !Number.isInteger(info.thumbwidth) ||
      !Number.isInteger(info.thumbheight) || info.thumbwidth<300 || info.thumbwidth>1280 ||
      info.thumbheight<160 || info.thumbheight>1400 || info.thumbheight>1.25*info.thumbwidth) return
  // Wikimedia thumbnails are under the hashed, versioned Commons file tree.
  if (!/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/[a-f\d]\/[a-f\d]{2}\/[^\/?#\\\s]+\/\d+px-[^\/?#\\\s]+\.jpe?g$/i.test(info.thumburl)) return
  const meta = info.extmetadata || {}
  const author = metadataText(meta.Artist?.value || meta.Attribution?.value)
  const license = metadataText(meta.LicenseShortName?.value)
  const publicDomain = /^(Public domain|CC0(?: 1.0)?)$/i.test(license)
  const licenseURL = String(meta.LicenseUrl?.value || '').replace(/^http:/,'https:')
  if (!publicDomain && (!author || author.length>320 || !/^CC BY(?:-SA)? [1-4]\.\d$/i.test(license) ||
      !/^https:\/\/creativecommons\.org\/licenses\/by(?:-sa)?\/[1-4]\.\d\/(?:[a-z]{2}\/)?$/i.test(licenseURL))) return
  const href = 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.title.replaceAll(' ','_')).replace('File%3A','File:')
  return {url:info.thumburl, title, credit:author.slice(0,320)||'Wikimedia Commons', href, license, ...(!publicDomain&&{licenseURL})}
}

async function read(response, max) {
  if (Number(response.headers.get('content-length'))>max || !response.body) {
    await response.body?.cancel()
    throw Error('Invalid length')
  }
  let length=0
  const chunks=[]
  for await (const chunk of response.body) {
    if ((length+=chunk.byteLength)>max) throw Error('Media too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks,length)
}

// Coalesce repeated views, honor provider backoff, and bound concurrent
// fetches and retained image bytes.
export function createPhotoLookup({fetch=globalThis.fetch,clock=Date.now}={}) {
  const cache = new Map(), pending = new Map(), queue = [], throttle = new Map()
  let active=0, size=0
  function pump() {
    if (active>=3 || !queue.length) return
    active++
    queue.shift()().finally(()=>{active--;pump()})
  }
  async function load(q) {
    const signal = AbortSignal.timeout(8500)
    async function request(url,accept) {
      const host = new URL(url).host
      const group = host.endsWith('.wikipedia.org') || host.endsWith('.wikivoyage.org') || host.endsWith('.wikimedia.org') ? 'wiki' : host
      if (throttle.get(group)>clock()) throw Error('Rate limited')
      const response = await fetch(url,{signal,redirect:'error',credentials:'omit',headers:{accept,'user-agent':agent}})
      if (response.status===429 || response.status===503) {
        const retry = response.headers.get('retry-after')
        const at = /^\d+$/.test(retry)?clock()+Number(retry)*1000:Date.parse(retry)
        throttle.set(group,Math.max(throttle.get(group)||0,Number.isFinite(at)&&at>clock()?at:clock()+MINUTE))
      }
      if (!response.ok || response.redirected) {
        await response.body?.cancel()
        throw Error('No media')
      }
      return response
    }
    async function json(url) {
      const response = await request(url,'application/json')
      const data = JSON.parse((await read(response,164*1024)).toString('utf8'))
      return data.query?.pages || []
    }
    let photo
    if (q.photo) {
      const preview=previews.get(q.photo)
      if (!preview || preview.expires<=Date.now()) return {}
      photo={url:preview.href,credit:preview.provider==='google'?'Google Hotels':'Agoda'}
    } else {
      const files=await candidates(q,json)
      if (!files.size) return {}
      const pages = await json(queryURL('commons.wikimedia.org',{
        titles:[...files.keys()].join('|'),prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:640,
        iiextmetadatafilter:'Artist|Attribution|LicenseShortName|LicenseUrl',iiextmetadatalanguage:'en'
      }))
      const candidatesByFile = new Map(pages.map(p=>[p.title,commonsPhoto(p,files)]))
      photo = [...files.keys()].map(k=>candidatesByFile.get(k)).find(Boolean)
      if (!photo) return {}
    }
    const {url,...attribution}=photo
    const response = await request(url,'image/jpeg,image/webp')
    const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    const data = await read(response,600*1024)
    if (mime==='image/jpeg' ? data[0]!==255 || data[1]!==216 || data[2]!==255 :
        mime!=='image/webp' || data.toString('ascii',0,4)!=='RIFF' || data.toString('ascii',8,12)!=='WEBP') return {}
    return {...attribution,src:'data:'+mime+';base64,'+data.toString('base64')}
  }
  return async input=>{
    const q=terms(input)
    if (!q) return {}
    const key=JSON.stringify(q)
    const cached=cache.get(key)
    if (cached?.expires>clock()) return cached.result
    if (pending.has(key)) return pending.get(key)
    if (pending.size>=12) return {}
    const task = new Promise(resolve=>queue.push(async()=>{
      try {
        const result=await load(q).catch(()=>({}))
        const bytes = result.src?.length||0
        if (cache.delete(key)) size-=cached.bytes
        cache.set(key,{result,bytes,expires:clock()+(bytes?15*MINUTE:MINUTE)})
        size+=bytes
        while (size>12*1024*1024 || cache.size>64) {
          const first=cache.keys().next().value
          size-=cache.get(first).bytes
          cache.delete(first)
        }
        resolve(result)
      } finally {pending.delete(key)}
    }))
    pending.set(key,task)
    pump()
    return task
  }
}

export const lookupPhoto=createPhotoLookup()
