import assert from 'node:assert/strict'
import test from 'node:test'
import {createPhotoLookup,registerHotelPhoto} from './media.mjs'
import {comparePrices} from './providers.mjs'

const location={name:'Almaty',country:'Kazakhstan',lat:43.2421,lng:76.9201}
const page={title:location.name,ns:0,pageimage:'Almaty_skyline.jpg',coordinates:[{lat:43.2,lon:76.9}]}
const thumbnail='https://upload.wikimedia.org/wikipedia/commons/thumb/b/b1/Almaty_skyline.jpg/640px-Almaty_skyline.jpg'
const file={title:'File:Almaty skyline.jpg',imageinfo:[{
  mime:'image/jpeg',thumburl:thumbnail,thumbwidth:640,thumbheight:370,
  extmetadata:{Artist:{value:'<a href="https://example.invalid">D. Sample</a>'},
    LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'}}
}]}
const jpeg=()=>new Response(new Uint8Array([255,216,255,224]),{headers:{'content-type':'image/jpeg'}})
function mock({article=page,media=file,render=jpeg}={}) {
 const calls=[]
 const fetch=async (url,config)=>{
   const u=new URL(url)
   calls.push({u,config})
   if(u.host==='commons.wikimedia.org')return Response.json({query:{pages:[media]}})
   if(u.pathname==='/w/api.php')return Response.json({query:{pages:[article]}})
   return render()
 }
 return {lookup:createPhotoLookup({fetch}),calls}
}

test('shares requests, removes profile fields and shows the actual photographer, license and file',async()=>{
 const {lookup,calls}=mock()
 const extra={passport:'India',residence:'UAE',notes:'private',budget:1234,start:'2031-01-20'}
 const [first,second]=await Promise.all([lookup({...location,...extra}),lookup(location)])
 assert.equal(first,second)
 assert.equal(first,await lookup(location))
 assert.equal(first.credit,'D. Sample')
 assert.equal(first.href,'https://commons.wikimedia.org/wiki/File:Almaty_skyline.jpg')
 assert.equal(first.licenseURL,'https://creativecommons.org/licenses/by-sa/4.0/')
 assert.match(first.src,/^data:image\/jpeg;base64,/)
 assert.equal(calls.length,3)
 assert.match(calls[0].u.searchParams.get('titles'),/Almaty/)
 assert.equal(calls[2].u.href,thumbnail)
 for(const {u,config} of calls) {
   assert.equal(config.redirect,'error')
   assert.equal(config.credentials,'omit')
   assert.ok(config.signal)
   assert.deepEqual(Object.keys(config.headers).sort(),['accept','user-agent'])
   assert.doesNotMatch(decodeURIComponent(u.href),/India|UAE|private|1234|2031/)
 }
})

test('country imagery excludes maps and flags, and tourist sites require a nearby article',async()=>{
 const {lookup,calls}=mock({article:{ns:0,title:'Kazakhstan',images:[
   {title:'File:Flag_of_Kazakhstan.jpg'},{title:'File:Map of Kazakhstan.jpg'},{title:'File:Almaty skyline.jpg'}]}})
 assert.equal((await lookup({kind:'country',country:'Kazakhstan'})).title,'Kazakhstan')
 assert.equal(calls[0].u.hostname,'en.wikivoyage.org')
 assert.equal(calls[1].u.searchParams.get('titles'),'File:Almaty skyline.jpg')
 const sight=mock()
 assert.deepEqual(await sight.lookup({...location,kind:'sight',lat:4}),{})
 assert.equal(sight.calls.length,1)
})

test('example hotels are identified by coordinates and hotel article. Named hotels require same title',async()=>{
 const hotel={...page,title:'Example Hotel',description:'Hotel in Almaty, Kazakhstan'}
 const input={...location,kind:'hotel',name:''}
 const {lookup,calls}=mock({article:hotel})
 assert.equal((await lookup(input)).title,'Example Hotel')
 assert.match(calls[0].u.searchParams.get('gsrsearch'),/nearcoord:25km,43.24,76.92/)
 assert.equal((await lookup({...input,name:'Example Hotel'})).title,'Example Hotel')
 assert.deepEqual(await lookup({...input,name:'Another Hotel'}),{})
 assert.deepEqual(await lookup({...input,lng:77.9}),{})
 for(const description of ['former hotel','city in Asia','movie about a hotel bombing']) {
   assert.deepEqual(await mock({article:{...hotel,description}}).lookup(input),{})
 }
})

test('rejects user-provided URLs, malformed names and arbitrary hotel photo tokens before fetch',async()=>{
 const {lookup,calls}=mock()
 for(const input of [{kind:'hotel',name:'Stay'}, {kind:'url',name:'Paris'}, {name:'//host'}, {name:'https://example.org'},
   {name:'BKK|Paris'}, {name:'A1234567'}, {name:'intitle:hotel'}, {photo:'https://example.com/image.jpg'}]) {
   assert.deepEqual(await lookup(input),{})
 }
 assert.equal(calls.length,0)
})

test('does not follow arbitrary image hosts or use uncredited media, unsafe content or excessive byte sizes',async()=>{
 for(const patch of [
   {thumburl:thumbnail.replace('wikimedia.org','wikimedia.org.evil.test')},
   {thumburl:thumbnail+'?token=private'}, {thumburl:thumbnail.replace('https:','http:')},
   {thumburl:'https://127.0.0.1/private'}, {thumburl:'https://upload.wikimedia.org/api/private.jpg'},
   {extmetadata:{}}, {mime:'image/svg+xml'}, {thumbheight:18000}
 ]) {
   const {lookup,calls}=mock({media:{...file,imageinfo:[{...file.imageinfo[0],...patch}]}})
   assert.deepEqual(await lookup(location),{})
   assert.equal(calls.length,2)
 }
 for(const render of [
   ()=>new Response('not jpeg',{headers:{'content-type':'image/jpeg'}}),
   ()=>new Response(new Uint8Array(800000),{headers:{'content-type':'image/jpeg'}}),
   ()=>Response.redirect('https://outside.example'),
   ()=>new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}}),
   ()=>{throw Error('unreachable')}
 ]) assert.deepEqual(await mock({render}).lookup(location),{})
})

test('hotel thumbnails use a supplier-only, expiring capability without exposing third party addresses',async()=>{
 const url='http://pix6.agoda.net/hotelimages/114/1144213/1144213_151221114003864914.jpg?s=800x600'
 const photo=registerHotelPhoto('agoda',url)
 assert.match(photo,/^[\w-]{24}$/)
 const {calls,lookup}=mock()
 const data=await lookup({photo})
 assert.equal(data.credit,'Agoda')
 assert.equal(calls.length,1)
 assert.equal(calls[0].u.href,'https://pix6.agoda.net/hotelimages/114/1144213/1144213_151221114003864914.jpg?s=640x480')
 assert.doesNotMatch(JSON.stringify(data),/pix6/)
 for(const invalid of [url+'#x',url.replace('agoda.net','agoda.net.example'),url+'?secret=1',
  url.replace('pix6','nobody@pix6'),url.replace('/114/','/../'), 'https://localhost/door']) {
   assert.equal(registerHotelPhoto('agoda',invalid),undefined)
 }
 assert.equal(registerHotelPhoto('google',url),undefined)
})

test('Google Hotels preserves only handles attached to a priced result',async()=>{
 const img='https://lh5.googleusercontent.com/proxy/SAMPLE_abcd=s287-w287-h192-n-k-no-v1'
 const input={origin:'CCU',city:'Almaty',country:'Kazakhstan',destination:'ALA',start:'2099-01-01',end:'2099-01-04',adults:2,rooms:1,currency:'AED'}
 const fetch=async url=>{
   const search_parameters=Object.fromEntries(new URL(url).searchParams)
   return Response.json({search_parameters,properties:[
     {name:'No price',images:[{thumbnail:img}]},
     {name:'Hotel A',total_rate:{extracted_after_taxes_fees:200},images:[{thumbnail:img}]},
     {name:'Hotel B',total_rate:{extracted_after_taxes_fees:300},images:[{thumbnail:'https://invalid.example/p'}]}
   ]})
 }
 const {quotes}=await comparePrices(input,undefined,{env:{SERPAPI_KEY:'fixture'},fetch})
 assert.equal(quotes.length,2)
 assert.equal(quotes[0].title,'Hotel A')
 assert.equal(quotes[1].photo,undefined)
 assert.doesNotMatch(JSON.stringify(quotes),/googleusercontent|fixture/)
 const {lookup,calls}=mock()
 assert.equal((await lookup({photo:quotes[0].photo})).credit,'Google Hotels')
 assert.equal(calls[0].u.href,img)
})

test('respects service cooldowns on 429, limits concurrency and evicts negative results',async()=>{
 let now=0, calls=0
 const limited=createPhotoLookup({clock:()=>now,fetch:async()=>{
   calls++
   return new Response(null,{status:429,headers:{'Retry-After':'100'}})
 }})
 await limited(location)
 now=70_000
 await limited({name:'Paris'})
 assert.equal(calls,1)
 now=101_000
 await limited(location)
 assert.equal(calls,2)
 let active=0,peak=0
 const many=createPhotoLookup({fetch:async()=>{
   active++;peak=Math.max(peak,active)
   await new Promise(r=>setTimeout(r,5))
   active--
   return Response.json({})
 }})
 await Promise.all(Array.from({length:20},(_,i)=>many({name:'Place '+i})))
 assert.equal(peak,3)
})

test('gallery uses real nearby property examples only for unpriced stays and varies country views',async()=>{
 const {collectionPhoto}=await import('./ui/photo-library.mjs')
 const {airports}=await import('./ui/gateways.mjs')
 const {default:images}=await import('./ui/images.json',{with:{type:'json'}})
 function photo(id,kind,patch={}){
  const {country,lat,lng}=airports.find(a=>a.id===id)
  return collectionPhoto({kind,id,country,lat,lng,...patch},airports,images)
 }
 for(const id of ['HKT','BKK','SIN','DXB','DAD']){
  const data=photo(id,'hotel')
  assert.match(data.src,/^https:\/\/images\.unsplash\.com\/photo-/)
  assert.match(data.href,/^https:\/\/unsplash\.com\/photos\//)
  assert.equal(photo(id,'hotel',{quote:{title:'Another property'}}),null)
  assert.equal(photo(id,'hotel',{name:'Other Hotel'}),null)
  assert.equal(photo(id,'hotel',{country:'Canada'}),null)
 }
 assert.match(photo('HKT','hotel').title,/Phuket Patong/)
 assert.match(photo('DXB','hotel',{country:'United Arab Emirates'}).title,/Burj Al Arab/)
 assert.equal(photo('HKT','country').src,images.BKK.url)
 assert.equal(photo('BKK','country').src,images.HKT.url)
 assert.equal(photo('CMB','place',{name:'Galle & Unawatuna',lat:6.03,lng:80.2}).title,'Galle Fort')
 assert.equal(photo('CMB','hotel',{lat:6.03,lng:80.2}),null)
})
