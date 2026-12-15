// These photographs are for visual context. They are never hotel offers.
// Each source page names the depicted property or the location in its caption.
const examples = [
 ['HKT','Avista Hideaway Phuket Patong','1699614710659-10b528333c60','a-view-of-a-pool-from-a-balcony-XHQgreKq32g','Sung Jin Cho'],
 ['BKK','lebua at State Tower','1698613714373-1cbff9ec9d96','a-tall-white-building-with-a-gold-dome-on-top-Blu5Vku7NCU','Jayanth Muppaneni'],
 ['SIN','Marina Bay Sands','1787691903345-01e091c06a1b','marina-bay-sands-hotel-in-singapore-bUmoKjRRlIY','Patrick'],
 ['DXB','Burj Al Arab','1786288359548-a9140247b267','burj-al-arab-hotel-in-dubai-pJz6jbXpoiE','AlaDin Habboubi'],
 ['DAD','InterContinental Danang Sun Peninsula Resort','1722428667763-3d1cae40635d','a-view-of-the-ocean-from-the-top-of-a-hill-IaU73ERMe3k','Van Space']
]
const galle=['Galle Fort','1734279135089-a3cb47fa52bf','an-aerial-view-of-a-small-island-in-the-middle-of-the-ocean-0sHfOCIsA2Y','Sarmat Batagov']
const normal=s=>s?.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()||''
const areas={'united arab emirates':'uae','hong kong':'hong kong sar',turkey:'turkiye','viet nam':'vietnam'}
const area=s=>areas[normal(s)]||normal(s)
function byline([title,image,slug,by]){
 return {src:'https://images.unsplash.com/photo-'+image+'?w=860&h=530&fit=crop&crop=entropy&fm=jpg&q=85',
  href:'https://unsplash.com/photos/'+slug,credit:by+' · Unsplash',title,illustrative:true}
}
export function collectionPhoto({kind,id,name,country,lat,lng,quote},airports,collection){
 const same=p=>p&&area(p.country)===area(country)
 const nearby=p=>same(p)&&Number.isFinite(lat)&&Number.isFinite(lng)&&
   Math.hypot(lat-p.lat,(lng-p.lng)*Math.cos(lat*Math.PI/180))<.28
 const airport=key=>airports.find(p=>p.id===key)
 function gateway(p){
  const asset=collection[p?.id]
  return asset?{src:asset.url,href:asset.src,credit:'Unsplash',title:p.name,illustrative:true}:null
 }
 if(kind==='hotel'){
  // Never attach an area example to the price or identity of another hotel.
  if(name||quote)return null
  const match=examples.find(([code])=>nearby(airport(code)))
  return match?byline(match.slice(1)):null
 }
 if(kind==='country'){
  const places=airports.filter(p=>same(p)&&collection[p.id])
  if(area(country)==='sri lanka'&&nearby(airport('CMB')))return byline(galle)
  return gateway(places.find(p=>!nearby(p))||places[0])
 }
 if(area(country)==='sri lanka'&&/\bgalle(?: fort)?\b/.test(normal(name))&&
   (kind==='place'||normal(name)==='galle fort'))return byline(galle)
 if(kind==='sight'){
  if(nearby(airport('BKK'))&&/^wat arun\b/.test(normal(name)))return gateway(airport('BKK'))
  return null
 }
 const p=airport(id)
 if(p&&same(p)&&normal(name).includes(normal(p.name)))return gateway(p)
 return gateway(airports.find(a=>nearby(a)&&normal(name).includes(normal(a.name))))
}
