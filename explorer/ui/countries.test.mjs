import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {JSDOM} from 'jsdom'
import {findCountries, resolveCountry, countries} from './countries.mjs'
import {defaults} from './planner.mjs'

test('offline country list covers all ISO codes plus Kosovo and resolves names and both codes unambiguously',()=>{
  assert.equal(countries.length,250)
  for (const c of countries) {
    assert.match(c.code,/^[A-Z]{2}$/)
    assert.match(c.alpha3,/^[A-Z]{3}$/)
    for (const query of [c.code,c.alpha3,c.name]) {
      assert.equal(resolveCountry(query),c)
      assert.equal(findCountries(query)[0],c)
    }
  }
})

test('country lookup recognizes everyday labels and keeps incomplete matches and document numbers out',()=>{
  for (const [term,code] of [
    [' UAE ','AE'],['U.A.E.','AE'],['Emirates','AE'],['U.K.','GB'],['Britain','GB'],
    ['U.S.A.','US'],['US','US'],['indian','IN'],['Cote d Ivoire','CI'],['Türkiye','TR'],
    ['Bharat','IN'],['new zealand','NZ'],['deutschland','DE'],['Macau','MO']
  ]) {
    assert.equal(resolveCountry(term)?.code,code,term)
    assert.equal(findCountries(term)[0]?.code,code,term)
  }
  assert.equal(findCountries('Dubai')[0]?.code,'AE')
  assert.equal(findCountries('Indi')[0]?.code,'IN')
  for(const value of ['Dubai','Indi','U','United','India 1234','A1234567',null,'']) {
    assert.equal(resolveCountry(value),undefined)
  }
  assert.equal(findCountries('A1234567').length,0)
})

const {outputFiles} = await build({
  stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
    import {createElement} from 'react'
    import {createRoot} from 'react-dom/client'
    import {flushSync} from 'react-dom'
    import {Profile} from './profile.jsx'
    const root = createRoot(document.querySelector('main'))
    window.mount = props=>flushSync(()=>root.render(createElement(Profile,props)))
    window.flush = flushSync
  `},
  outfile:'profile.js',bundle:true,write:false,minify:true,
  define:{'process.env.NODE_ENV':'"production"'}
})

function render(t,initial={}) {
  const {window:w} = new JSDOM('<!doctype html><main></main>',{runScripts:'outside-only'})
  t.after(()=>w.close())
  w.eval(outputFiles.find(f=>f.path.endsWith('.js')).text)
  const saves = []
  w.mount({q:{...defaults(),...initial},commit:next=>saves.push(next)})
  const el = selector=>w.document.querySelector(selector)
  const click = selector=>w.flush(()=>el(selector).click())
  const type = (selector,value) => {
    const target=el(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target),'value').set.call(target,value)
    w.flush(()=>target.dispatchEvent(new w.Event('input',{bubbles:true})))
  }
  const press = (selector,key) => w.flush(()=>el(selector).dispatchEvent(
    new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})
  ))
  return {el,click,type,press,saves,doc:w.document}
}
const pass = 'input[name=passport]', home = 'input[name=residence]'

test('country combobox works with arrows, escape, enter and pointer selection',t=>{
  const {type,el,click,press,doc,saves} = render(t)
  type(pass,'Uni')
  const initial=el(pass).getAttribute('aria-activedescendant')
  assert.ok(doc.getElementById(initial))
  press(pass,'ArrowDown')
  assert.notEqual(el(pass).getAttribute('aria-activedescendant'),initial)
  press(pass,'ArrowUp')
  assert.equal(el(pass).getAttribute('aria-activedescendant'),initial)
  press(pass,'Escape')
  assert.equal(el(pass).getAttribute('aria-expanded'),'false')
  assert.equal(el(pass).value,'Uni')
  type(pass,'ind')
  press(pass,'Enter')
  assert.equal(el(pass).value,'India')
  assert.equal(el(pass).getAttribute('aria-expanded'),'false')
  type(home,'uae')
  click('[role=option]')
  assert.equal(el(home).value,'United Arab Emirates')
  click('.primary')
  assert.equal(saves.length,1)
  assert.equal(saves[0].passport,'India')
  assert.equal(saves[0].residence,'United Arab Emirates')
})

test('country validation blocks ambiguous fragments and document numbers, allows blank or exact aliases',t=>{
  const {type,el,click,saves} = render(t)
  type(pass,'Indi')
  type(home,'A123456')
  click('.primary')
  assert.equal(saves.length,0)
  assert.equal(el(pass).getAttribute('aria-invalid'),'true')
  assert.equal(el(home).getAttribute('aria-invalid'),'true')
  type(pass,'IND')
  type(home,'')
  click('.primary')
  assert.equal(saves[0].passport,'India')
  assert.equal(saves[0].residence,'')
})

test('interests search by theme, retain prior choices, and save the same travel profile',t=>{
  const {type,el,click,saves} = render(t,{interests:['Museums'],style:'Boutique'})
  const search = 'input[aria-label="Search interests"]'
  assert.equal(el('.profile select').value,'Boutique')
  assert.equal(el('[aria-pressed=true]').textContent,'Museums')
  type(pass,'jpn')
  click('[role=option]')
  type(home,'can')
  click('[role=option]')
  type(search,'sea')
  assert.equal(el('.interestGrid button').textContent,'Beaches')
  click('.interestGrid button')
  type(search,'adult')
  assert.equal(el('.interestGrid button').textContent,'Adult nightlife (18+)')
  click('.interestGrid button')
  click('.primary')
  assert.equal(saves[0].style,'Boutique')
  assert.equal(saves[0].passport,'Japan')
  assert.equal(saves[0].residence,'Canada')
  assert.deepEqual(Array.from(saves[0].interests),['Museums','Beaches','Adult nightlife (18+)'])
})

test('Residence shortcut needs an exact passport, requires a click and never overwrites a residence',t=>{
  const {type,el,click,saves}=render(t)
  assert.equal(el('.profileQuick'),null)
  type(pass,'Norw')
  assert.equal(el('.profileQuick'),null)
  click('[role=option]')
  assert.equal(el(pass).value,'Norway')
  assert.equal(el(home).value,'')
  assert.match(el('.profileQuick').textContent,/Use passport country for residence/)
  type(home,'Den')
  assert.equal(el('.profileQuick'),null)
  type(home,'')
  click('.profileQuick')
  assert.equal(el(home).value,'Norway')
  assert.equal(el('.profileQuick'),null)
  type(pass,'jpn')
  click('[role=option]')
  assert.equal(el('.profileQuick'),null)
  click('.primary')
  assert.equal(saves[0].passport,'Japan')
  assert.equal(saves[0].residence,'Norway')
})
