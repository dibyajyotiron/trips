import { feature, mesh } from 'topojson-client'
import world from 'world-atlas/countries-50m.json' with { type: 'json' }
export const D=Math.PI/180, clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
export function cart(p){const a=p.lng*D,b=p.lat*D;return [Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)]}
export function rotate([x,y,z],lon,lat){
 const a=lon*D,b=lat*D,d=x*Math.sin(a)+z*Math.cos(a)
 return [x*Math.cos(a)-z*Math.sin(a),y*Math.cos(b)-d*Math.sin(b),y*Math.sin(b)+d*Math.cos(b)]
}
export function coordinates(x,y,lon,lat){
 const d=x*x+y*y
 if(d>1)return null
 const z=Math.sqrt(1-d),a=lat*D
 return {lat:Math.asin(clamp(y*Math.cos(a)+z*Math.sin(a),-1,1))/D,lng:((Math.atan2(x,z*Math.cos(a)-y*Math.sin(a))/D+lon+540)%360+360)%360-180}
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=v=>{
 const r=Math.hypot(...v)
 return r>1e-9?v.map(x=>x/r):null
}
const bearing=([x,y,z])=>({lon:Math.atan2(x,z)/D,lat:Math.atan2(y,Math.hypot(x,z))/D})
const unwrap=(from,to)=>from+((to-from+540)%360+360)%360-180

// The second axis is tangent to the globe at departure. This also handles
// antipodal pairs where the usual sin(angle) denominator would be zero.
function greatCircle(a,b){
 const cos=clamp(dot(a,b),-1,1),angle=Math.acos(cos)
 const tangent=unit(b.map((v,i)=>v-cos*a[i]))||unit([a[2],0,-a[0]])||[1,0,0]
 return {angle,point(t,r=1){
  if(t===0)return a
  if(t===1)return b
  const x=Math.cos(t*angle)*r,y=Math.sin(t*angle)*r
  return a.map((v,i)=>v*x+tangent[i]*y)
 }}
}
export function curve(start,end){
 const {angle,point}=greatCircle(cart(start),cart(end))
 const lift=Math.min(.16,angle*.13)
 return Array.from({length:97},(_,i)=>point(i/96,1+lift*Math.sin(Math.PI*i/96)))
}
export function routeView(origin,destination){
 const {lat,lng:lon}=destination
 if(origin.unmapped)return {lon,lat,zoom:1.22}
 const a=cart(origin),b=cart(destination)
 const mid=unit(a.map((x,i)=>x+b[i]))
 // On a nearly antipodal route it is impossible to see both endpoints
 // clearly at once. Prioritize the selected destination in that case.
 if(!mid||dot(mid,b)<.055)return {lon,lat,zoom:1}
 // A camera exactly on the great circle sees the lifted route edge-on.
 // Move a few degrees off its plane and recompute the enclosing radius.
 const [x,y,z]=a,[u,v,w]=b
 const side=unit([y*w-z*v,z*u-x*w,x*v-y*u])
 const offset=side?.[1]>0?-.235:.235
 const eye=side?unit(mid.map((value,i)=>value+offset*side[i])):mid
 const depth=Math.min(dot(a,eye),dot(b,eye))
 const extent=Math.sqrt(Math.max(0,1-depth*depth))
 return {...bearing(eye),zoom:clamp(.76/Math.max(.01,extent),.82,1.62)}
}

// Search the small set of possible bounding circles for the shortlist.
// A tight spherical cap is supported by at most three points. If no
// hemisphere covers everything, show the largest visible subset.
export function overview(origin,results){
 if(!results.length)return {lon:origin.lng+11,lat:clamp(origin.lat-2,-61,61),zoom:1}
 if(results.length===1)return routeView(origin,results[0])
 // A long, accumulated shortlist still draws every marker. Bound only the
 // cubic search for camera candidates and score each against the full list.
 const places=(origin.unmapped?results:[origin,...results]).map(cart)
 const candidates=places.length>18?Array.from({length:18},(_,i)=>places[Math.round(i*(places.length-1)/17)]):places
 let best,score=-1
 const test=v=>{
  const center=unit(v)
  if(!center)return
  const depths=places.map(p=>dot(center,p))
  const shown=depths.filter(z=>z>.04)
  if(!shown.length)return
  const nearestRim=Math.min(...shown)
  const value=shown.length*10+(depths[0]>.04?2:0)+nearestRim
  if(value>score){
   best={...bearing(center),zoom:clamp(.77/Math.sqrt(Math.max(.01,1-nearestRim*nearestRim)),.84,1.54)}
   score=value
  }
 }
 for(const [i,a] of candidates.entries()){
  test(a)
  for(let j=i+1;j<candidates.length;j++){
   const b=candidates[j]
   test(a.map((v,t)=>v+b[t]))
   for(let k=j+1;k<candidates.length;k++){
    const [x,y,z]=a.map((v,t)=>v-b[t]),[l,m,n]=a.map((v,t)=>v-candidates[k][t])
    const normal=[y*n-z*m,z*l-x*n,x*m-y*l]
    test(normal);test(normal.map(v=>-v))
   }
  }
 }
 return best
}

// Glide between camera centres on a great circle, pulling back a little
// mid-flight. Blend to north-up interpolation near a pole to avoid flips.
export function flight(from,to){
 const dest={...to,lon:unwrap(from.lon,to.lon)}
 const a=cart({lng:from.lon,lat:from.lat}),b=cart({lng:dest.lon,lat:dest.lat})
 const arc=greatCircle(a,b)
 const span=Math.abs(dest.lon-from.lon)
 const blend=clamp((150-span)/45,0,1)*clamp((85-Math.max(Math.abs(from.lat),Math.abs(dest.lat)))/15,0,1)
 const lift=Math.min(.32,arc.angle*.14)*Math.min(1,Math.min(from.zoom,dest.zoom))
 const scale=Math.log(dest.zoom/from.zoom)
 return {
  duration:clamp(420+arc.angle*330+Math.abs(scale)*270,420,1600),
  at(progress){
   if(progress<=0)return from
   if(progress>=1)return dest
   const t=progress*progress*(3-2*progress)
   const lon=from.lon+(dest.lon-from.lon)*t
   const lat=from.lat+(dest.lat-from.lat)*t
   const p=bearing(arc.point(t))
   return {
    lon:lon+(unwrap(lon,p.lon)-lon)*blend,
    lat:lat+(p.lat-lat)*blend,
    zoom:Math.max(.68,from.zoom*Math.exp(scale*t-lift*Math.sin(Math.PI*t)))
   }
  }
 }
}
const countries=feature(world,world.objects.countries).features
export const names=countries.map(f=>f.properties.name)
// Hit-test against the unwrapped polygons instead of interpreting blended
// country-ID pixels at borders. A single texel can span a small island.
function contains(ring,x,y){
 let hit=false
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [xi,yi]=ring[i],[xj,yj]=ring[j]
  if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit
 }
 return hit
}
export function geography(){
 // Store country index, outline and coverage in separate texture channels.
 const regions=[]
 const c=document.createElement('canvas'),w=c.width=4096,h=c.height=w/2
 const ctx=c.getContext('2d')
 // Natural Earth uses continuous rings across the date line. Unwrap them
 // before rasterizing, then repeat any overflow on the opposite edge.
 const path=points=>{
   if(!points.length)return
   let prev=points[0][0],lo=prev,hi=prev
   const unwrapped=points.map(([lon,lat])=>{
     const x=lon+360*Math.round((prev-lon)/360)
     lo=Math.min(lo,x);hi=Math.max(hi,x);prev=x
     return [x,lat]
   })
   const first=unwrapped[0],last=unwrapped.at(-1)
   const closed=points[0][0]===points.at(-1)[0]&&points[0][1]===points.at(-1)[1]
   if(closed&&Math.abs(first[0]-last[0])>180){
     const pole=first[1]>0?90:-90
     unwrapped.push([last[0],pole],[first[0],pole])
   }
   const plot=shift=>unwrapped.forEach(([x,y],i)=>ctx[i?'lineTo':'moveTo']((x+shift+180)*w/360,(90-y)*h/180))
   plot(0)
   if(hi>180)plot(-360)
   if(lo< -180)plot(360)
   return {points:unwrapped,lo,hi}
 }
 ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)
 countries.forEach(({geometry:g},i)=>{
   if(!g)return
   ctx.fillStyle='rgb('+(i+1)+',0,255)'
   for(const poly of g.type==='Polygon'?[g.coordinates]:g.coordinates){
     ctx.beginPath()
     const rings=poly.map(path)
     ctx.fill('evenodd')
     let south=Infinity,north=-Infinity
     for(const ring of rings)for(const [,y] of ring.points){
      south=Math.min(south,y);north=Math.max(north,y)
     }
     regions.push({south,north,rings,name:names[i]})
   }
 })
 const find=pt=>{
  if(!pt)return ''
  const {lat,lng}=pt
  for(const area of regions){
   if(lat<area.south||lat>area.north)continue
   let inside=false
   for(const {points,lo,hi} of area.rings){
    const x=lng<lo?lng+360:lng>hi?lng-360:lng
    if(x>=lo&&x<=hi&&contains(points,x,lat))inside=!inside
   }
   if(inside)return area.name
  }
  return ''
 }
 const lines=mesh(world,world.objects.countries,(a,b)=>a!==b).coordinates
 ctx.beginPath();lines.forEach(path)
 ctx.globalCompositeOperation='lighter'
 ctx.lineWidth=1.3;ctx.strokeStyle='#00ff00';ctx.stroke()
 return {c,find,lines}
}
const fragment=`precision highp float;
varying vec2 v;
uniform vec2 size, center, angles;
uniform float radius, pick, hover, drift, opacity, dusk, research;
uniform sampler2D surfaceMap, cities, borders, clouds;
vec2 atlasUV(vec3 n) {
 float y=n.y*cos(angles.y)+n.z*sin(angles.y);
 float e=n.z*cos(angles.y)-n.y*sin(angles.y);
 return vec2(fract(.5+(atan(n.x,e)+angles.x)/6.2831853),.5-asin(clamp(y,-1.,1.))/3.14159265);
}
float cloudCover(vec3 normal) {
 vec2 uv=atlasUV(normal);
 return texture2D(clouds,vec2(fract(uv.x+drift),uv.y)).r;
}
void main(){
 vec2 p=(v*size-center)/radius;
 float d=length(p);
 // Zero RGB outside the sphere, including on premultiplied WebKit surfaces.
 if(d>=1.){gl_FragColor=vec4(0.);return;}
 float z=sqrt(max(1.-d*d,0.));
 vec3 n=vec3(p,z);
 vec3 sun=normalize(vec3(.746,.666,dusk));
 float f=dot(n,sun);
 float day=smoothstep(-.17,.21,f);
 float direct=sqrt(max(0.,f));
 vec2 uv=atlasUV(n);
 vec3 tex=texture2D(surfaceMap,uv).rgb;
 vec3 atlas=texture2D(borders,uv).rgb;
 vec3 lights=texture2D(cities,uv).rgb;

 // Intersect the view ray with a thin shell above the terrain. Project a
 // second ray from the ground towards the sun for moving, oblique shadows.
 const float shell=.0036;
 vec3 high=vec3(p,sqrt(z*z+shell))*inversesqrt(1.+shell);
 float cloud=cloudCover(high);
 float above=max(0.,f);
 vec3 shade=normalize(n+sun*(sqrt(above*above+shell)-above));
 float shadow=cloudCover(shade);
 float silver=max(0.,cloud-shadow);
 float water=1.-atlas.b;
 vec3 sea=vec3(.008,.046,.114)+tex*vec3(.23,.55,.69);
 vec3 land=mix(tex,vec3(dot(tex,vec3(.299,.587,.114))),.17)*vec3(1.06,1.03,.94);
 vec3 ground=mix(land,sea,water);
 float reflection=max(0.,dot(n,normalize(sun+vec3(0.,0.,1.))));
 float glitter=(.22*pow(reflection,19.)+.47*pow(reflection,93.))*water;
 vec3 sunlight=ground*(.26+.92*direct)+vec3(.013,.044,.087);
 sunlight=(sunlight+glitter*vec3(1.,.83,.63))*(1.-.52*shadow);

 // Localized amber city lights with a small contribution from the
 // surrounding land. Keep the unlit oceans dark and quiet.
 vec3 night=vec3(.005,.012,.037)+tex*vec3(.027,.051,.09)+lights*vec3(.25,.23,.19);
 float lamp=smoothstep(.095,.82,lights.r);
 vec2 stepUV=vec2(.0004,.0008);
 float spill=texture2D(cities,uv+stepUV).r+texture2D(cities,uv-stepUV).r;
 night+=vec3(.94,.52,.19)*(lamp+.18*max(0.,spill-.25))+lamp*lamp*vec3(.36,.43,.34);
 vec3 color=mix(night,sunlight,day);
 float warm=1.-smoothstep(0.,.28,abs(f));
 float cloudDay=smoothstep(-.145,.16,dot(high,sun));
 vec3 haze=mix(vec3(1.,.71,.52),vec3(.965,.984,1.),smoothstep(-.035,.35,f));
 vec3 cloudLight=mix(vec3(.114,.16,.238),haze*(.52+.53*direct+.23*silver),cloudDay);
 color=mix(color,cloudLight,min(.93,cloud*1.06)*(.39+cloudDay*.61));
 color+=warm*vec3(.056,.025,.014);

 // Atmospheric extinction increases with the distance the light travels
 // through air. Confine the bright solar limb to the inside edge.
 float edge=1.-z;
 float lightSide=smoothstep(-.56,.92,dot(p,sun.xy));
 float scatter=(.054+.55*lightSide)*pow(edge,2.1);
 color=mix(color,vec3(.24,.49,.73),scatter);
 float sunward=length(p-normalize(sun.xy));
 float flare=exp(-sunward*8.)*(1.-smoothstep(.32,1.9,dusk));
 float glint=exp(-sunward*36.)*(1.-smoothstep(.21,1.95,dusk));
 color+=flare*vec3(.74,.38,.12)*pow(edge,1.34);
 color+=pow(edge,12.)*vec3(.66,.85,1.)*(.048+lightSide*.92+flare*.54);
 color+=glint*vec3(1.95,1.48,.9)*pow(edge,2.4);
 if(research>0.){
  // A thin, surface-locked graticule at 15-degree intervals. Fade at
  // grazing angles and around the poles to avoid moiré.
  vec2 grid=abs(fract(uv*vec2(24.,12.)+.5)-.5);
  grid.x*=length(vec2(n.x,n.z*cos(angles.y)-n.y*sin(angles.y)));
  float line=1.-smoothstep(.02,.88,min(grid.x,grid.y)*radius*.2617994);
  float mask=smoothstep(.035,.38,z)*smoothstep(.01,.11,min(uv.y,1.-uv.y));
  color=color*(1.-.22*research)+vec3(.14,.14,.13)*mask*line*research;
 }
 // The focused country stays highlighted even while inspecting a neighbour.
 float selected=step(.5,pick)*(1.-step(.42,abs(atlas.r*255.-pick)))*atlas.b;
 float inspected=step(.5,hover)*(1.-step(.42,abs(atlas.r*255.-hover)))*atlas.b;
 color+=atlas.g*vec3(.75,.85,1.)*.15*smoothstep(0.,.28,z);
 color=mix(color,vec3(1.,.665,.24),selected*.26);
 color=mix(color,vec3(1.,.91,.65),inspected*.18);
 float alpha=opacity*smoothstep(0.,.82,(1.-d)*radius);
 gl_FragColor=vec4(clamp(color,0.,1.)*alpha,alpha);
}`
export function renderer(canvas,geo,redraw){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true,powerPreference:'low-power'})
 if(!gl)return null
 const program=gl.createProgram()
 for(const [type,source] of [[gl.VERTEX_SHADER,'attribute vec2 a; varying vec2 v; void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}'],[gl.FRAGMENT_SHADER,fragment]]){
   const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader)
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
   gl.attachShader(program,shader);gl.deleteShader(shader)
 }
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const index=gl.getAttribLocation(program,'a')
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
 gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,2,gl.FLOAT,false,0,0)
 let done=false
 const blank=document.createElement('canvas');blank.width=blank.height=1
 const max=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),window.innerWidth<800?4096:8192)
 let loaded=0
 function texture(name,num,source){
   const handle=gl.createTexture()
   function bind(item) {
     if(done)return
     gl.activeTexture(gl.TEXTURE0+num);gl.bindTexture(gl.TEXTURE_2D,handle)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
     if(item.width>max){
       const res=document.createElement('canvas');res.width=max;res.height=max/2
       res.getContext('2d').drawImage(item,0,0,max,max/2);item=res
     }
     gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,item)
     if(name!=='borders'&&item.width>1&&(item.width&(item.width-1))===0){
       gl.generateMipmap(gl.TEXTURE_2D)
       gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
     }
     gl.uniform1i(gl.getUniformLocation(program,name),num)
   }
   if(typeof source!=='string')return bind(source)
   bind(blank)
   const img=new Image()
   img.onload=()=>{bind(img);loaded++;redraw()}
   img.onerror=()=>{loaded++;redraw()}
   img.src='/explore/'+source
 }
 texture('borders',0,geo.c);texture('cities',1,'earth.jpg');texture('clouds',2,'clouds.jpg');texture('surfaceMap',3,'day.jpg')
 const u=Object.fromEntries('size center angles radius pick hover drift opacity dusk research'.split(' ').map(k=>[k,gl.getUniformLocation(program,k)]))
 return {
   get ready(){return loaded===3},
   draw(w,h,cx,cy,r,lon,lat,selected,now,dusk,research=0,hover=''){
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.uniform2f(u.size,w,h);gl.uniform2f(u.center,cx,h-cy);gl.uniform2f(u.angles,lon*D,lat*D)
    gl.uniform1f(u.radius,r);gl.uniform1f(u.pick,names.indexOf(selected)+1)
    gl.uniform1f(u.hover,names.indexOf(hover)+1)
    gl.uniform1f(u.drift,(now/2400000)%1);gl.uniform1f(u.opacity,loaded>=2?1:.44)
    gl.uniform1f(u.research,research);gl.uniform1f(u.dusk,dusk);gl.drawArrays(gl.TRIANGLES,0,3)
   },
   close(){done=true;gl.getExtension('WEBGL_lose_context')?.loseContext()}
 }
}

// Keep this layer independent of the flight animation. Natural Earth contours
// include coastlines as well as shared borders, so an island is as legible
// as a landlocked destination. Use the exact same projection as the markers.
const outlines=new Map()
function boundary(name){
 if(!outlines.has(name)){
  const g=countries[names.indexOf(name)]?.geometry
  if(!g)return []
  const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates
  const rings=polygons.flat().map(points=>{
   const vectors=new Float32Array(points.length*3)
   points.forEach(([lng,lat],i)=>vectors.set(cart({lng,lat}),i*3))
   return vectors
  })
  outlines.set(name,rings)
 }
 return outlines.get(name)
}
export function drawCountries(ctx,{cx,cy,r,lon,lat,choices=[],selected='',hover='',fallback=false}){
 const sinLon=Math.sin(lon*D),cosLon=Math.cos(lon*D),sinLat=Math.sin(lat*D),cosLat=Math.cos(lat*D)
 const queue=new Set(choices)
 // Draw the hovered and selected boundaries over any shared borders.
 queue.delete(selected);queue.delete(hover)
 if(selected)queue.add(selected)
 if(hover)queue.add(hover)
 if(!queue.size)return
 ctx.save()
 ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip()
 ctx.lineJoin='round';ctx.lineCap='round'
 for(const name of queue){
  const inspecting=name===hover,focused=name===selected
  let clipped=false,visible=false
  ctx.beginPath()
  for(const ring of boundary(name)){
   let pen=false
   for(let i=0;i<ring.length;i+=3){
    const x=ring[i],y=ring[i+1],z=ring[i+2]
    const depth=x*sinLon+z*cosLon
    if(y*sinLat+depth*cosLat<=0){
     clipped=true;pen=false
     continue
    }
    const px=cx+r*(x*cosLon-z*sinLon),py=cy-r*(y*cosLat-depth*sinLat)
    if(pen)ctx.lineTo(px,py)
    else ctx.moveTo(px,py)
    pen=visible=true
   }
  }
  if(!visible)continue
  // Never fill across a clipped horizon. The WebGL surface supplies
  // independent hover and selection tint all the way to the limb.
  if(!clipped){
   ctx.fillStyle=fallback&&(inspecting||focused)?'#ffc16059':focused||inspecting?'#ffcf850e':'#ffcd7328'
   ctx.fill('evenodd')
  }
  const width=inspecting?1.55:focused?1.35:1
  ctx.lineWidth=width+1.6;ctx.strokeStyle='#20170768';ctx.stroke()
  ctx.lineWidth=width
  ctx.strokeStyle=inspecting?'#fffbee':focused?'#ffd182':'#ffe7b3cd'
  ctx.stroke()
 }
 ctx.restore()
}
