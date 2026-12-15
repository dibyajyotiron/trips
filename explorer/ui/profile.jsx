import {localRetention} from './storage.mjs'
import React, {useId, useRef, useState, useLayoutEffect} from 'react'
import {
  IdentificationCard, HouseLine, CaretDown, Check, MagnifyingGlass, X, ArrowRight,
  TreePalm, DiscoBall, Buildings, Tree, ForkKnife, Bank, Heart, Mountains, FlowerLotus,
  PersonSimpleHike, Church, ShoppingBag, Martini, MusicNotes, PaintBrushBroad, SketchLogo,
  Binoculars, Sailboat, FishSimple, RoadHorizon, PersonSimpleSki, Confetti, BabyCarriage,
  WheelchairMotion, Compass, LockSimple
} from '@phosphor-icons/react'
import {countries, findCountries, resolveCountry} from './countries.mjs'
import {originMarket} from '../markets.mjs'
import {marketPatch} from './planner.mjs'
import './profile.css'
import {Personal} from './personal.jsx'

const themes = [
  ['Beaches', TreePalm, 'sea ocean coast sand islands beach sun relaxation'],
  ['Cities', Buildings, 'city urban skylines downtown metropolis'],
  ['Nature', Tree, 'parks forest outdoors waterfalls lake garden landscape'],
  ['Nightlife', DiscoBall, 'party clubs dance bars music nightlife social'],
  ['Food', ForkKnife, 'dining street food cooking cuisine restaurants'],
  ['Culture', Bank, 'history heritage traditions old town'],
  ['Romance', Heart, 'romantic honeymoon couples dates'],
  ['Adventure', Mountains, 'sports active climbing mountains'],
  ['Wellness', FlowerLotus, 'spa yoga retreat rest relax hot springs'],
  ['Hiking', PersonSimpleHike, 'trek walking trails outdoors'],
  ['Architecture', Church, 'design historic buildings landmarks monuments temples'],
  ['Shopping', ShoppingBag, 'markets fashion'],
  ['Adult nightlife (18+)', Martini, 'adults only nightlife shows cabaret clubs'],
  ['Live music', MusicNotes, 'concert gigs jazz'],
  ['Art', PaintBrushBroad, 'painting exhibitions galleries'],
  ['Museums', SketchLogo, 'collections galleries history art'],
  ['Wildlife', Binoculars, 'animals safari birding'],
  ['Sailing', Sailboat, 'yacht boat cruises sea water'],
  ['Diving', FishSimple, 'snorkelling snorkeling scuba underwater coral sea reef'],
  ['Road trips', RoadHorizon, 'drive car scenic routes'],
  ['Skiing', PersonSimpleSki, 'snow winter sports snowboarding'],
  ['Festivals', Confetti, 'events celebrations holidays party'],
  ['Family', BabyCarriage, 'children kids baby parents'],
  ['Accessible travel', WheelchairMotion, 'access disability wheelchair mobility step free']
]
const icons = new Map(themes.map(([name,icon]) => [name,icon]))
export function InterestIcon({name,...props}) {
  const Icon = icons.get(name) || Compass
  return <Icon aria-hidden="true" {...props}/>
}

function CountryField({field,label,Icon,value,onChange,invalid}) {
  const id = useId(), input = useRef(), menu = useRef()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(-1)
  const [all, setAll] = useState(false)
  const country = resolveCountry(value)
  const matches = open ? findCountries(all ? '' : value) : []
  const active = matches[index]
  const optionId = c => id+'-'+c.code
  const reveal = () => {
    if (open) return
    setOpen(true)
    setAll(!!country)
    setIndex(country ? findCountries('').indexOf(country) : -1)
  }
  const choose = c => {
    onChange(c.name)
    setOpen(false)
    input.current.focus()
  }
  useLayoutEffect(() => {
    if (active) menu.current?.children[index]?.scrollIntoView?.({block:'nearest'})
  }, [active,index])
  const keyDown = e => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const down = e.key === 'ArrowDown'
      if (!open) {
        reveal()
        if (!country) setIndex(down ? 0 : findCountries(value).length - 1)
      } else if (matches.length) {
        setIndex(down ? (index + 1) % matches.length : (index <= 0 ? matches.length - 1 : index - 1))
      }
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      if (active) choose(active)
    }
  }
  return <div className="countryCombo">
    <label htmlFor={id}>{label}</label>
    <div className="countryEntry">
      {country ? <span className="countryCode" aria-hidden="true">{country.code}</span> : <Icon aria-hidden="true"/>}
      <input ref={input} id={id} data-focus={field === 'passport' ? true : undefined}
        name={field} autoComplete="off" spellCheck="false" maxLength={96}
        role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open ? id+'-options' : undefined}
        aria-activedescendant={active && optionId(active)}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? id+'-error' : undefined}
        placeholder={field === 'passport' ? 'Issuing country' : 'Where you live'}
        value={value} onClick={reveal} onKeyDown={keyDown}
        onFocus={e => {if (country) e.currentTarget.select()}}
        onBlur={() => {
          setOpen(false)
          if (country && value !== country.name) onChange(country.name)
        }}
        onChange={e => {
          const next = e.target.value
          onChange(next)
          setOpen(true)
          setAll(false)
          setIndex(next.trim() ? 0 : -1)
        }}/>
      <button type="button" aria-label={'Show options for '+label.toLowerCase()}
        onMouseDown={e=>e.preventDefault()} onClick={()=>{input.current.focus();open ? setOpen(false) : reveal()}}>
        <CaretDown aria-hidden="true"/>
      </button>
    </div>
    {invalid && <small role="alert" id={id+'-error'}>Choose a country or leave this field blank.</small>}
    {open && <div className="countryResults">
      <ul ref={menu} id={id+'-options'} role="listbox" aria-label={label}>
        {matches.map((c,i) => <li key={c.code} id={optionId(c)}
          role="option" aria-selected={index===i} onMouseDown={e=>e.preventDefault()}
          onClick={()=>choose(c)}>
          <span className="countryCode">{c.code}</span>
          {c.name}
          {c === country && <Check aria-hidden="true"/>}
        </li>)}
      </ul>
      {!matches.length && <small role="status">No match. Try a country name or code.</small>}
    </div>}
  </div>
}

function Interests({values,onChange}) {
  const [term,setTerm] = useState('')
  const id = useId()
  const words = term.toLowerCase().trim().split(/\s+/)
  const extras = values.filter(n => !icons.has(n)).map(n => [n,Compass,''])
  const shown = [...extras,...themes].filter(([name,,keywords]) =>
    words.every(w => (name.toLowerCase()+' '+keywords).includes(w)))
  const toggle = name => {
    if (values.includes(name)) onChange(values.filter(x => x!==name))
    else if (values.length < 24) onChange([...values,name])
  }
  return <section className="interestEditor" aria-labelledby={id}>
    <div className="profileHeading">
      <h3 id={id}>Your interests</h3>
      {!!values.length && <button className="textLink" type="button" onClick={()=>onChange([])}>Clear all</button>}
    </div>
    <div className="interestSearch">
      <MagnifyingGlass aria-hidden="true"/>
      <input aria-label="Search interests" autoComplete="off" value={term}
        placeholder="Search interests" onChange={e=>setTerm(e.target.value)}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Enter') {e.preventDefault();if(term.trim() && shown.length) toggle(shown[0][0])}
          if(e.key==='Escape' && term) {e.preventDefault();e.stopPropagation();setTerm('')}
        }}/>
      {term && <button type="button" aria-label="Clear interest search" onClick={()=>setTerm('')}><X/></button>}
      <small aria-live="polite">{values.length ? values.length+' selected' : 'Choose any'}</small>
    </div>
    <div className="interestGrid">
      {shown.map(([name]) => {
        const has = values.includes(name)
        return <button type="button" key={name} aria-pressed={has}
          disabled={!has && values.length>=24} onClick={()=>toggle(name)}>
          <InterestIcon name={name} weight={has?'fill':'regular'}/><span>{name}</span>
        </button>
      })}
    </div>
    {!shown.length && <p role="status">No matches. You can add other interests in your trip notes.</p>}
    {values.length>=24 && <small role="status">You’ve chosen 24 interests. Remove one to pick another.</small>}
  </section>
}

const filters = [
  ['style','Stay',['Budget','Comfort','Premium','Luxury']],
  ['pace','Pace',['Slow','Balanced','Packed']],
  ['weather','Weather',['Any','Warm','Mild','Cold']]
]
const marketOptions = countries.map(c=><option key={c.code} value={c.code}>{c.name}</option>)

export function MarketSelect({origin,marketOverride='',onChange,compact=false,...props}) {
  const code=originMarket(origin)
  const auto='Auto · '+(resolveCountry(code)?.name || code)
  return <select aria-label="Booking market" title={resolveCountry(marketOverride)?.name || auto}
    {...props} value={marketOverride} onChange={e=>onChange(e.target.value)}>
    <option value="">{compact?'Auto · '+code:auto}</option>
    {marketOptions}
  </select>
}

function PrivacyNote() {
  return <div className="profilePrivacy">
    <LockSimple aria-hidden="true"/>
    <small>{localRetention()}. Trips shares these preferences with ChatGPT during research. Travel sites don’t receive your passport, residence or interests.</small>
  </div>
}

export function Profile({q,commit,saved}) {
  // A saved profile can finish loading while this sheet is open. Apply only the user's edits.
  const [edits,setEdits] = useState({})
  const [submitted,setSubmitted] = useState(false)
  const patch = fields => setEdits(old => ({...old,...fields}))
  const v = {...q,...edits}
  // Old bookmarks predate the Auto control. Keep the market those quotes used.
  const autoMarket=originMarket(v.origin)
  const override=v.marketOverride ?? (v.market===autoMarket?'':v.market)
  const marketName=resolveCountry(override || autoMarket)?.name || override || autoMarket
  const passportCountry = resolveCountry(v.passport)
  const canSave = key => !v[key]?.trim() || !!resolveCountry(v[key])
  const save = e => {
    e.preventDefault()
    setSubmitted(true)
    const invalid = ['passport','residence'].find(k => !canSave(k))
    if (invalid) {
      const input = e.currentTarget.elements.namedItem(invalid)
      input.focus()
      input.scrollIntoView?.({block:'center'})
      return
    }
    // Resolve Auto at submit time in case the profile's airport arrived late.
    const marketEdit=edits.marketOverride===undefined?{}:marketPatch(v.origin,edits.marketOverride)
    commit({...v,...marketEdit,passport:passportCountry?.name || '',residence:resolveCountry(v.residence)?.name || ''})
  }
  const countryProps = key => ({
    field:key,value:v[key] || '',invalid:submitted && !canSave(key),onChange:x=>patch({[key]:x})
  })
  return <form className="profile tripProfile" autoComplete="off" spellCheck={false} onSubmit={save}>
    <div className="profileBody">
      <section className="travelSetup" aria-label="Traveller details">
        <h3>Passport &amp; residence</h3>
        <CountryField {...countryProps('passport')} label="Passport country" Icon={IdentificationCard}/>
        <CountryField {...countryProps('residence')} label="Residence country" Icon={HouseLine}/>
        {passportCountry && !v.residence?.trim() && <button type="button" className="textLink profileQuick"
          onClick={()=>patch({residence:passportCountry.name})}>
          Use passport country for residence <ArrowRight/>
        </button>}
        <small>Both countries help check entry rules. Leave out document numbers.</small>
        <div className="profileSelects">
          {filters.map(([key,title,options])=><label key={key}>{title}
            <span>
              <select value={v[key]} onChange={e=>patch({[key]:e.target.value})}>
                {[...new Set([...options,v[key]])].filter(Boolean).map(x=>
                  <option key={x} value={x}>{x}</option>)}
              </select>
              <CaretDown aria-hidden="true"/>
            </span>
          </label>)}
          <label>Booking market
            <span>
              <MarketSelect compact origin={v.origin} marketOverride={override}
                onChange={marketOverride=>patch({marketOverride})}/>
              <CaretDown aria-hidden="true"/>
            </span>
          </label>
        </div>
        <small className="marketHelp" aria-live="polite">{override
          ? <>{marketName} stays selected when you change airports. <button className="textLink" type="button"
              onClick={()=>patch({marketOverride:''})}>Use Auto</button></>
          : <>Auto follows your departure airport ({v.origin} · {marketName}).</>}</small>
        <label>Places or experiences to avoid
          <input value={v.avoid || ''} onChange={e=>patch({avoid:e.target.value})}
            placeholder="Optional" maxLength={500}/>
        </label>
      </section>
      <Interests values={v.interests || []} onChange={interests=>patch({interests})}/>
      <Personal value={v} onChange={patch} saved={saved}/>
      <PrivacyNote/>
    </div>
    <div className="profileActions">
      <PrivacyNote/>
      <button className="primary" type="submit">Save preferences <Check weight="bold"/></button>
    </div>
  </form>
}
