import test from 'node:test'
import assert from 'node:assert/strict'
import {countryIdentity,pinCaption} from './map-countries.mjs'
import {gateways} from './gateways.mjs'
import {names} from './map.mjs'

test('Natural Earth names and all indexed airports resolve to the same country',()=>{
 for(const key of names){
  const country=countryIdentity(key)
  assert.equal(country.atlas,key)
  assert.equal(countryIdentity(country.name).atlas,key)
  if(country.code)assert.match(country.flag,/^\p{Regional_Indicator}{2}$/u)
  for(const airport of gateways[key]||[]){
   if(!airport.via)assert.equal(countryIdentity(airport).atlas,key)
  }
 }
})

test('country aliases and cross-border gateways keep the destination flag',()=>{
 for(const [name,atlas,flag] of [
   ['Viet Nam','Vietnam','🇻🇳'],['UAE','United Arab Emirates','🇦🇪'],
   ['Türkiye','Turkey','🇹🇷'],['United States','United States of America','🇺🇸'],
   ['Czech Republic','Czechia','🇨🇿'],['New Zealand','New Zealand','🇳🇿'],
   ['DR Congo','Dem. Rep. Congo','🇨🇩'],['North Macedonia','Macedonia','🇲🇰']
 ]){
  const result=countryIdentity(name)
  assert.equal(result.atlas,atlas)
  assert.equal(result.flag,flag)
 }
 const visit={...gateways.Monaco[0],atlas:'Monaco'}
 assert.equal(countryIdentity(visit).flag,'🇲🇨')
 assert.equal(pinCaption(visit).line,'Via Nice · NCE')
 assert.equal(countryIdentity('Somewhere').flag,'')
})

import {shortlistSelection} from './map-countries.mjs'
test('clicking a highlighted country keeps the shortlisted city and flexible dates unless a different airport is chosen',()=>{
 const goa={id:'GOI',country:'India',name:'Goa',start:'2027-02-02',end:'2027-02-16',days:[{title:'Panjim'}]}
 const paris={id:'CDG',country:'France'}
 const delhi={id:'DEL',country:'India'}
 assert.equal(shortlistSelection('India',null,paris,[goa]),goa)
 assert.equal(shortlistSelection('India',null,delhi,[goa]),delhi)
 assert.equal(shortlistSelection('India',goa,delhi,[goa]),goa)
 assert.equal(shortlistSelection('India',delhi,paris,[goa]),undefined)
 assert.equal(shortlistSelection('Monaco',null,paris,[goa]),undefined)
})
