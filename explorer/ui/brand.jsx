import React from 'react'
import {columns,marks} from './brand-data.mjs'
import './brand.css'

const rows = Math.ceil(marks.length / columns)
const normalize = value => String(value || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'')
const first = value => Array.isArray(value) ? value[0] : value
const aliases = new Map(Object.entries({
  etihad:'EY', emiratesairlines:'EK', indigoairlines:'6E', airindialimited:'AI',
  akasa:'QP', airarabiauae:'G9', qatar:'QR', srilankan:'UL',
  vietjet:'VJ', malindoair:'OD', thaiairways:'TG', saudiairlines:'SV',
  swiss:'LX', swissairlines:'LX', latam:'LA', lot:'LO', ana:'NH', delta:'DL', sas:'SK',
  klmroyaldutchairlines:'KL', jetblue:'B6', jetstarairways:'JQ', united:'UA'
}))
const positions = new Map()
marks.forEach(([code,name],i) => {
  aliases.set(normalize(code),code)
  aliases.set(normalize(name),code)
  const x = (i % columns) / (columns-1) * 100
  const y = Math.floor(i / columns) / (rows-1) * 100
  positions.set(code,{backgroundSize:columns*100+'% '+rows*100+'%',backgroundPosition:x+'% '+y+'%'})
})

// Only local images are used. A search never tells a remote image host
// which airlines were returned. The visible name is printed beside each mark.
function Logo({code,name,size}) {
  const position = positions.get(code)
  const style = {width:size,height:size,...position}
  if (position) return <span className="flight-logo flight-logo--mark" aria-hidden="true" style={style}/>
  const words = String(name || '').match(/[\p{Letter}\d]+/gu) || []
  const initials = words.length > 1 ? words[0][0]+words[1][0] : words[0]?.slice(0,2)
  return <span className="flight-logo" aria-hidden="true" style={{...style,fontSize:size*.36}}>
    {initials?.toUpperCase() || '✈'}
  </span>
}

export function AirlineLogo({leg,airlines,size=44}) {
  const name = first(leg?.airlines) || first(airlines)
  const number = String(first(leg?.flightNumbers) || '').trim()
  const prefix = number.match(/^([a-z0-9]{2})[ -]*\d{1,5}[a-z]?$/i)?.[1]
  const code = aliases.get(normalize(leg?.carrierCode)) || aliases.get(normalize(prefix)) || aliases.get(normalize(name))
  return <Logo code={code} name={name || leg?.carrierCode || prefix} size={size}/>
}

export function SiteLogo({name,size=20}) {
  return <Logo code={aliases.get(normalize(name))} name={name} size={size}/>
}
