import assert from 'node:assert/strict'
import test from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { build } from 'esbuild'
import { gateways } from './gateways.mjs'
import { fileURLToPath } from 'node:url'

// Reuse the project's browser bundler for the atlas JSON import. A real Skia
// canvas supplies exact pixel coverage and channel values, even without a DOM.
const [{contents}] = (await build({
  entryPoints: [fileURLToPath(new URL('./map.mjs', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'esm'
})).outputFiles
const mod = await import('data:text/javascript;base64,' + Buffer.from(contents).toString('base64'))
const { cart, rotate, coordinates, curve, geography, names } = mod
globalThis.document = {createElement(tag) { assert.equal(tag,'canvas');return createCanvas(1,1) }}
const atlas = geography()
delete globalThis.document
const locations = [
  ['France',48.8566,2.3522,'CDG'],
  ['Italy',41.9028,12.4964,'FCO'],
  ['United Kingdom',51.5074,-.1278,'LHR'],
  ['India',22.5726,88.3639,'CCU'],
  ['India',28.6139,77.209,'DEL'],
  ['Thailand',13.7563,100.5018,'BKK'],
  ['Australia',-25.34,131.04,'SYD'],
  ['Brazil',-15.7939,-47.8828,'GRU'],
  ['United States of America',40.77,-111.89,'JFK'],
  ['Japan',35.676,139.65,'HND'],
  ['Russia',67,179.8,'SVO'],
  ['Russia',67,-179.8,'SVO'],
]
function same(a,b,epsilon=1e-8) {
  assert.ok(Math.abs(a - b) < epsilon, a+' ≠ '+b)
}
const wrap = degrees => ((degrees + 180) % 360 + 360) % 360 - 180

test('country names, city gateways and packed channel IDs agree at representative points', () => {
  const { c, find } = atlas
  assert.equal(c.width,4096)
  assert.equal(c.height,2048)
  assert.ok(names.length <= 255)
  assert.equal(new Set(names).size,names.length)
  const ctx=c.getContext('2d')
  for (const [country,lat,lng,airport] of locations) {
    assert.equal(find({lat,lng}),country, 'bad atlas lookup at '+lat+','+lng)
    assert.ok(gateways[country]?.some(a=>a.id===airport),country+' missing '+airport)
    const [r,,b] = ctx.getImageData(Math.floor((lng+180)*c.width/360),Math.floor((90-lat)*c.height/180),1,1).data
    assert.equal(names[r-1],country)
    assert.ok(b>250)
  }
  assert.equal(find({lat:0,lng:-140}), '')
  assert.equal(find(null), '')
  assert.equal(find({lat:3,lng:179.8}), '')
  assert.equal(find({lat:3,lng:-179.8}), '')
})

test('forward cartesian rotation followed by screen picking hits the proper country at every scale', () => {
  for (const [country,lat,lng] of locations) {
    for (const [dlon,dlat] of [[0,0],[-11,-2],[37,-20],[-66,7],[720,0],[-1085,-8]]) {
      const lon=lng+dlon,latitude=Math.min(85,Math.max(-85,lat+dlat))
      const [x,y,z]=rotate(cart({lat,lng}),lon,latitude)
      assert.ok(z>0)
      same(x*x+y*y+z*z,1)
      for(const [w,h,r] of [[1040,780,312],[390,318,124],[1200,850,2095]]) {
        const cx=.501*w,cy=.49*h,px=cx+r*x,py=cy-r*y
        const point=coordinates((px-cx)/r,(cy-py)/r,lon,latitude)
        same(point.lat,lat);same(wrap(point.lng-lng),0)
        assert.equal(atlas.find(point),country)
      }
    }
  }
  for (const [country,lat,lng] of locations.slice(0,5)) {
    const [x,y,z]=rotate(cart({lat,lng}),12,48)
    assert.ok(z>0)
    assert.equal(atlas.find(coordinates(x,y,12,48)),country)
  }
})

test('coordinates reject off-sphere picks and preserve orientation across the date line', () => {
  for (const [x,y] of [[0,1.01],[1.01,0],[-.8,.8],[-2,-3]]) assert.equal(coordinates(x,y,0,0),null)
  for (const [x,y,expected] of [[0,0,-180],[.5,0,-150],[-.5,0,150],[1,0,-90],[-1,0,90]]) {
    const point=coordinates(x,y,180,0);same(point.lng,expected)
  }
  const c=curve({lng:179,lat:0},{lng:-179,lat:0})
  const longitudes=c.map(vector=>Math.atan2(vector[0],vector[2])*180/Math.PI)
  same(longitudes[0],179);same(longitudes.at(-1),-179)
  assert.ok(longitudes.every(lng=>Math.abs(lng)>178.99))
  assert.ok(c.every(vec=>Math.hypot(...vec)>=1-1e-8))
  assert.equal(atlas.find(coordinates(0,0,180,67)), 'Russia')
  assert.equal(atlas.find({lat:67,lng:180}), 'Russia')
  assert.equal(atlas.find({lat:67,lng:0}), '')
  assert.equal(atlas.find({lat:67,lng:-23}), '')
  assert.equal(atlas.find({lat:67,lng:100}), 'Russia')
  assert.equal(atlas.find({lat:67,lng:-150}), 'United States of America')
  assert.equal(atlas.find({lat:67,lng:24}), 'Finland')
  for(const lng of [-179,-40,0,90,179])assert.equal(atlas.find({lat:-88,lng}), 'Antarctica')
})

test('thousands of visible picks agree with an independent spherical projection and UV calculation', t => {
  let count=0
  const rad=Math.PI/180
  for(const [lon,lat] of [[0,0],[12,48],[88,23],[179.9,68],[-179.9,-58],[792,85],[-721,-85]]) {
    for(let glat=-87;glat<=87;glat+=4)for(let glon=-180;glon<180;glon+=4) {
      const a=glat*rad,b=lat*rad,d=(glon-lon)*rad
      const x=Math.cos(a)*Math.sin(d)
      const y=Math.sin(a)*Math.cos(b)-Math.cos(a)*Math.cos(d)*Math.sin(b)
      const z=Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(d)*Math.cos(b)
      const v=rotate(cart({lat:glat,lng:glon}),lon,lat)
      same(v[0],x);same(v[1],y);same(v[2],z)
      if(z<.03)continue
      const pt=coordinates(x,y,lon,lat)
      same(pt.lat,glat);same(wrap(pt.lng-glon),0)
      const uvx=.5+(Math.atan2(x, z*Math.cos(b)-y*Math.sin(b))+lon*rad)/(2*Math.PI)
      const uvy=.5-Math.asin(y*Math.cos(b)+z*Math.sin(b))/Math.PI
      same(wrap(uvx*360-180-pt.lng),0)
      same(90-uvy*180,pt.lat)
      count++
    }
  }
  t.diagnostic(count+' visible points')
})

test('selected route frames both endpoints, even across the antimeridian',()=>{
 const start={lat:22.57,lng:88.36}
 for(const end of [{lat:43.24,lng:76.92},{lat:48.87,lng:2.33},{lat:35.7,lng:139.7},{lat:37.62,lng:-122.38},{lat:-33.9,lng:151.2}]){
  const v=mod.routeView(start,end)
  for(const place of [start,end]){
   const [x,y,z]=rotate(cart(place),v.lon,v.lat)
   assert.ok(z>.03&&Math.hypot(x,y)*v.zoom<.85)
  }
 }
})

test('antipodal and coincident routes stay outside the planet for the whole arc',()=>{
 const from={lat:0,lng:45}
 for(const to of [{lat:0,lng:-135},{lat:-.000001,lng:-135},from]){
  const path=curve(from,to)
  assert.equal(path.length,97)
  path.forEach(point=>{
   const r=Math.hypot(...point)
   assert.ok(r>=1-1e-8&&r<=1.161)
  })
  assert.deepEqual(path[0],cart(from))
  assert.deepEqual(path.at(-1),cart(to))
 }
})

test('shortlist overview frames a cluster across the date line and distant European gateways',()=>{
 const origin={lat:22.57,lng:88.36}
 for(const stops of [
  [{lat:38.72,lng:-9.14},{lat:45.44,lng:12.31},{lat:49.45,lng:11.07}],
  [{lat:21.31,lng:-157.86},{lat:-17.71,lng:178.06},{lat:35.68,lng:139.69}],
  [{lat:7.88,lng:98.39},{lat:15.88,lng:108.34},{lat:6.04,lng:80.21}]
 ]){
  const {lon,lat,zoom}=mod.overview(origin,stops)
  for(const place of [origin,...stops]){
   const [x,y,z]=rotate(cart(place),lon,lat)
   assert.ok(z>.03&&Math.hypot(x,y)*zoom<=.85)
  }
 }
 const blind={unmapped:true,lat:0,lng:0}
 const fallback=mod.overview(blind,[{lat:54,lng:177},{lat:51,lng:-174}])
 assert.ok(Math.abs(fallback.lon)>170)
})

test('camera moves continuously along the short direction and reaches its exact target',()=>{
 for(const [from,to] of [
   [{lon:179,lat:11,zoom:1},{lon:-173,lat:20,zoom:2.4}],
   [{lon:36,lat:50,zoom:3},{lon:-144,lat:49,zoom:1}],
   [{lon:1525,lat:-82,zoom:1.2},{lon:82,lat:80,zoom:1}],
   [{lon:-18,lat:42,zoom:1},{lon:121,lat:-24,zoom:1.7}]
 ]){
  const path=mod.flight(from,to)
  assert.ok(path.duration>=420&&path.duration<=1600)
  let prev=path.at(0)
  assert.deepEqual(prev,from)
  for(let i=1;i<=500;i++){
   const p=path.at(i/500)
   assert.ok(Math.abs(p.lon-prev.lon)<1.2,'jump in longitude')
   assert.ok(Math.abs(p.lat-prev.lat)<1.2,'jump in latitude')
   assert.ok(p.zoom>=.68&&p.zoom<=Math.max(from.zoom,to.zoom)+1e-8)
   prev=p
  }
  same(prev.lat,to.lat)
  same(wrap(prev.lon-to.lon),0)
  same(prev.zoom,to.zoom)
 }
})

test('small island picks use the actual polygon rather than a blended texture index',()=>{
 for (const [lat,lng,name] of [[1.32,103.83,'Singapore'],[35.9,14.43,'Malta'],[10.28,103.98,'Vietnam'],[6.86,80.3,'Sri Lanka']]) {
  assert.equal(atlas.find({lat,lng}),name)
 }
})

test('the country layer follows the surface, outlines an island, and stays inside the limb',()=>{
 const canvas=createCanvas(660,660),ctx=canvas.getContext('2d')
 const camera={cx:330,cy:330,r:320,lon:80.6,lat:7.5}
 const alpha=()=>ctx.getImageData(0,0,660,660).data
 mod.drawCountries(ctx,{...camera,choices:['Sri Lanka']})
 const visible=alpha()
 assert.ok(visible[(330*660+330)*4+3]>0)
 assert.equal(visible[(330*660+280)*4+3],0)
 assert.ok(visible.some((n,i)=>i%4===3&&n>100),'visible island coastline')
 ctx.clearRect(0,0,660,660)
 mod.drawCountries(ctx,{...camera,selected:'Sri Lanka',lon:-99.4,lat:-7.5})
 assert.ok(!alpha().some(Boolean),'far side never paints through the globe')
 ctx.clearRect(0,0,660,660)
 mod.drawCountries(ctx,{...camera,selected:'India',hover:'Sri Lanka',choices:['Vietnam'],lon:-10})
 const edge=alpha()
 for(let y=0;y<660;y++)for(let x=0;x<660;x++){
  if((x-330)**2+(y-330)**2>322**2)assert.equal(edge[(y*660+x)*4+3],0)
 }
})
