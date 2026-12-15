import {gateways} from './gateways.mjs'
import {cart,clamp} from './map.mjs'

const fold=value=>value?.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase()
const day=date=>new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'})

// Prefer the locally indexed city. A stop that cannot be positioned must
// not silently borrow the coordinates of the previous hotel or the airport.
export function mapBases(place,atlas){
 const bases=place?.route?.bases
 if(!Array.isArray(bases)||bases.length<2)return []
 const mapped=[]
 for(const [index,base] of bases.entries()){
  const city=gateways[atlas]?.find(a=>fold(a.name)===fold(base.name))
  const point=city||(fold(place.name)===fold(base.name)?place:base)
  if(!Number.isFinite(point.lat)||!Number.isFinite(point.lng)||Math.abs(point.lat)>90||
     Math.abs(point.lng)>180||!base.name||!(base.nights>=1))return []
  mapped.push({id:'stop-'+index,name:base.name,country:place.country,lat:point.lat,lng:point.lng,
   index,nights:base.nights,dates:day(base.start)+' – '+day(base.end)})
 }
 return mapped
}

export function frameBases(bases){
 // Average unit vectors so an itinerary that crosses the date line stays together.
 const points=bases.map(cart)
 const [x,y,z]=points.reduce((sum,p)=>sum.map((v,i)=>v+p[i]),[0,0,0])
 const length=Math.hypot(x,y,z)
 if(length<1e-9)return {lon:bases[0].lng,lat:bases[0].lat,zoom:1}
 const rad=180/Math.PI
 const extent=Math.min(...points.map(p=>(p[0]*x+p[1]*y+p[2]*z)/length))
 return {lon:rad*Math.atan2(x,z),lat:rad*Math.atan2(y,Math.hypot(x,z)),
  zoom:extent<0?1:clamp(.62/Math.sqrt(Math.max(.001,1-extent*extent)),1,8)}
}
