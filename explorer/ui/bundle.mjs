import {build} from 'esbuild'
import {writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const out='../../public/explore/'
mkdirSync(out,{recursive:true})
const result=await build({entryPoints:['main.jsx'],bundle:true,minify:true,write:false,outfile:'trips.js',define:{'process.env.NODE_ENV':'"production"'},loader:{'.jpg':'dataurl','.woff2':'dataurl'},target:'es2022',legalComments:'inline'})
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-390 -390 780 780"><rect x="-390" y="-390" width="780" height="780" rx="205" fill="#0e1622"/><circle r="275" fill="none" stroke="#e6c485" stroke-width="26" stroke-dasharray="1515 213" transform="rotate(-25)"/><path d="M0 -310L160 136L0 70L-160 136Z" fill="#fffaf0" transform="rotate(42)"/><path d="M0 -310L160 136L0 70Z" fill="#e6c485" transform="rotate(42)"/></svg>'
const config={name:'Trips',short_name:'Trips',display:'standalone',start_url:'/',background_color:'#070a10',theme_color:'#070a10',icons:[{src:'/explore/icon.svg',type:'image/svg+xml',sizes:'any'}]}
const src='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#070a10"><meta name="referrer" content="same-origin"><title>Trips · Explore destinations</title><link rel="icon" href="data:image/svg+xml,'+encodeURIComponent(svg)+'">'
const body='</head><body><div id="root"></div>'
let js=result.outputFiles.find(f=>f.path.endsWith('.js')).text
let css=result.outputFiles.find(f=>f.path.endsWith('.css')).text
writeFileSync(out+'trips.js',js)
writeFileSync(out+'trips.css',css)
writeFileSync(out+'icon.svg',svg)
writeFileSync(out+'app.webmanifest',JSON.stringify(config))
writeFileSync(out+'index.html',src+'<link rel="manifest" href="/explore/app.webmanifest"><link rel="stylesheet" href="/explore/trips.css">'+body+'<script src="/explore/trips.js"></script></body></html>')
for (const file of ['earth.jpg','day.jpg','clouds.jpg']) copyFileSync(file,out+file)
console.log('Built the Trips server interface and local map assets.')
