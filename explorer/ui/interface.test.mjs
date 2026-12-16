import test from 'node:test'
import {JSDOM,VirtualConsole} from 'jsdom'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {costs,defaults,links,validate,shift,range} from './planner.mjs'
const files=name=>readFileSync(new URL('../../public/explore/'+name,import.meta.url),'utf8')
const html=files('index.html').replace('<script src="/explore/trips.js"></script>',''),script=files('trips.js')
const accountID='a3e8de90-5dfa-44f1-ac2e-72802eeac7ba'
const iris={id:'CDG',name:'Paris',country:'France',lat:48.857,lng:2.352}
const ref={title:'Travel office',url:'https://example.com/info'}
const responseFor=q=>({destinations:[iris,{id:'SJU',name:'San Juan',country:'Puerto Rico',lat:18,lng:-66},{id:'LIS',name:'Lisbon',country:'Portugal',lat:38.7,lng:-9.1}].map(d=>({...d,start:q.start,end:q.end,why:'Fits the dates',tradeoff:'Change planes',sights:['Seine'],sources:[ref],quotes:[],costs:{food:{total:230,estimated:true,url:ref.url,note:'Both adults'}}}))})
async function waitUntil(ready){
 for(let i=0;i<200;i++){
  if(ready())return
  await wait(20)
 }
 assert.fail('Timed out waiting for '+ready.toString())
}
async function render(t,{connected=true,authorized=connected,provider=false,mobile=false,desktop=true,vault=async ({action})=>action==='load'?{}:true,prepare}={}){
 let wego=false
 const w=mobile?390:1280,h=mobile?360:760,errors=[],requests=[],forms=[],logs=new VirtualConsole()
 logs.on('jsdomError',e=>{if(!e.message.includes('navigation'))errors.push(e)})
 const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'http://127.0.0.1:5173/',virtualConsole:logs})
 t.after(()=>dom.window.close())
 const win=dom.window,doc=win.document
 if(desktop&&vault)win.webkit={messageHandlers:{tripsVault:{postMessage:vault}}}
 if(desktop)Object.defineProperty(win.navigator,'userAgent',{value:'WebKit TripsDesktop/1.1'})
 win.addEventListener('error',e=>errors.push(e.error))
 Object.assign(win,{matchMedia:()=>({matches:true}),scrollTo(){},innerWidth:w,ResizeObserver:class{observe(){}disconnect(){}},fetch:async (url,init={})=>{
   const value=typeof init.body==='string'?JSON.parse(init.body):init.body
   requests.push([url,value])
   if(url==='/auth/status')return Response.json({signedIn:connected,planEnabled:authorized,activeId:connected?accountID:null,desktop,accounts:[]})
   if(url==='/auth/logout'){connected=authorized=false;return Response.json({revoked:true})}
   if(url==='/auth/login')return Response.json({authorizeURL:'https://auth.openai.com/api/accounts/authorize?state=test'})
   if(url==='/auth/desktop-result'){connected=authorized=true;return Response.json({status:'connected'})}
   if(url==='/wego/login')return Response.json({authorizeURL:'https://auth.wego.com/user-auth/v2/users/oauth/authorize?state=test'})
   if(url==='/wego/result'){wego=true;return Response.json({connected:true,pending:false})}
   if(url==='/wego/logout'){wego=false;return Response.json({connected:false})}
   if(url==='/api/providers')return Response.json({providers:[{id:'google',name:'Google',configured:provider},{id:'wego',name:'Wego',configured:wego}],wego:{connected:wego}})
   if(url==='/api/quotes')return Response.json({quotes:[{id:'g',sourceType:'supplier',start:value.start,end:value.end,origin:value.origin,destination:value.destination,adults:value.adults,kind:'flight',total:840,currency:'AED',provider:'Google',
    legs:[{from:value.origin,to:value.destination,departure:value.start+'T10:00',arrival:value.start+'T13:00',stops:0,minutes:180},
      {from:value.destination,to:value.origin,departure:value.end+'T10:00',arrival:value.end+'T13:00',stops:0,minutes:180}],checkedAt:new Date().toISOString(),url:ref.url}],sources:[],links:links({...iris,start:value.start,end:value.end},value)})
   if(url==='/api/research'){
    if(value.mode==='prices')return Response.json({sources:[ref],visa:'Check permit',weather:'Mild',transfers:'Airport rail',costs:{visa:{total:50,note:'Illustrative',estimated:true,url:ref.url}}})
    if(value.mode==='itinerary')return Response.json({days:[{title:'Walk the river',activities:['Walk'],places:['Seine'],date:value.start,end:value.end}],sources:[ref]})
    return Response.json(responseFor(value))
   }
   throw Error(url)
 }})
 const loginTab={opener:win,document:doc,close(){}}
 win.open=()=>loginTab
 win.HTMLFormElement.prototype.submit=function(){forms.push([this.getAttribute('action'),this.method]);connected=authorized=true}
 win.HTMLElement.prototype.scrollTo=()=>{}
 win.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 win.HTMLDialogElement.prototype.close=function(){this.open=false}
 Object.defineProperty(win.HTMLElement.prototype,'clientWidth',{get:()=>w})
 Object.defineProperty(win.HTMLElement.prototype,'clientHeight',{get:()=>h})
 const noop=()=>{}
 const ctx=new Proxy({getImageData:()=>({data:{}}),createRadialGradient:()=>({addColorStop:noop})},{get:(target,k)=>target[k]??noop})
 win.HTMLCanvasElement.prototype.getContext=type=>type==='2d'?ctx:null
 prepare?.(win)
 win.eval(script)
 const $=s=>doc.querySelector(s),all=s=>[...doc.querySelectorAll(s)]
 const click=async sel=>{const el=typeof sel==='string'?$(sel):sel;assert.ok(el,String(sel)+' not found');el.click();await wait(32);assert.deepEqual(errors,[])}
 const button=s=>all('button').find(b=>b.textContent.includes(s))
 const input=async(el,v)=>{
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v)
  el.dispatchEvent(new win.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));await wait(14)
 }
 await waitUntil(()=>requests.some(([url])=>url==='/auth/status')&&(!connected||$('.login')?.textContent.includes('My account')))
 if(!connected)await wait(32)
 assert.deepEqual(errors,[])
 const chooseCountries=async(passport,residence)=>{
  await input($('[name=passport]'),passport)
  await click('[role=option]')
  await input($('[name=residence]'),residence)
  await click('[role=option]')
 }
 return {requests,forms,win,doc,$,all,click,input,button,loginTab,chooseCountries}
}
for(const mobile of [true,false])test('Map, profile, editable prices and saved trips '+(mobile?'mobile':'desktop'),async t=>{
 const {$,click,input,all,button,requests}=await render(t,{mobile,connected:false})
 assert.ok($('.searchForm'))
 assert.equal(all('.candidate').length,0)
 await click(button('Visa & preferences'))
 const [pass,residence]=all('dialog input')
 await input(pass,'India');await input(residence,'United Arab Emirates')
 await click('dialog .primary')
 assert.match($('.preference').textContent,/India passport/)
 await click('.mapTop button')
 await input($('.searchBox input'),'France')
 await click('.listRow')
 assert.equal($('h2').textContent,'Paris')
 assert.equal($('.costBox strong').textContent,'Awaiting prices')
 assert.equal(all('.flight-board .fare-searches a').length,3)
 assert.equal(all('.offers .chips a').length,2)
 assert.deepEqual(requests.map(([u])=>u).sort(),['/api/providers','/auth/status'])
 await input($('.manual input'),'1120')
 assert.match($('.costBox').textContent,/Partial total/)
 await click('[aria-label="Save trip"]');await click(button('Saved'));await click('.saved button')
 assert.equal($('.manual input').value,'1120')
 await input($('.chooseCity'),'NCE');assert.equal($('h2').textContent,'Nice')
 assert.equal($('.manual input').value,'')
 assert.deepEqual(requests.map(([u])=>u).sort(),['/api/providers','/auth/status'])
})
test('Desktop handoff continues exactly one requested search and preserves flexible dates, profile and arbitrary AI picks',async t=>{
 const {$,click,all,input,button,requests}=await render(t,{connected:false})
 await click('.whenLine');await input($('input[aria-label="Flexible days"]'),'7');await click(button('Apply dates'))
 await input($('#wish'),'Prefer art and music')
 await click('.searchForm .primary')
 assert.equal(all('.candidate').length,3)
 const actions=requests.filter(r=>r[0]==='/api/research')
 assert.equal(actions.length,1);assert.equal(actions[0][1].mode,'discover')
 assert.equal(actions[0][1].flex,7);assert.equal(actions[0][1].notes,'Prefer art and music')
 await click($('.panel .stack .between .textLink:last-child'));assert.ok($('table').textContent.includes('San Juan'))
 await click('dialog .circle');await click('.cardBody')
 assert.equal($('h2').textContent,'Paris')
 await click(button('Research prices'));await click(button('Travel guide'))
 assert.match($('.panel').textContent,/Airport rail/)
 await click(button('Itinerary'));await click(button('Create itinerary'))
 assert.match($('.panel').textContent,/Walk the river/)
 await click('.login');await click(button('Sign out'));assert.ok($('.searchForm'))
})
test('Desktop sign-in alone does not start research. Map prices send no preferences.',async t=>{
 const {click,requests,$,input}=await render(t,{connected:false,provider:true})
 await click('.login');assert.ok(!requests.some(r=>r[0]==='/api/research'))
 await click('.mapTop button');await input($('.searchBox input'),'France');await click('.listRow')
 assert.match($('.costBox strong').textContent,/840/)
 const request=requests.find(r=>r[0]==='/api/quotes')[1]
 assert.equal(request.destination,'CDG');assert.equal(request.rooms,1);assert.ok(!('passport' in request||'notes' in request||'residence' in request))
})
test('Browser sign-in keeps the draft in the original tab and requires review before research',async t=>{
 const {click,forms,$,input,win,requests,loginTab,button}=await render(t,{connected:false,desktop:false})
 await input($('#wish'),'Morning markets')
 await click('.searchForm .primary')
 assert.equal(loginTab.opener,null)
 assert.deepEqual(forms,[['http://127.0.0.1:5173/auth/login','post']])
 assert.equal(win.sessionStorage.length,0)
 await wait(1400)
 assert.match($('.toast').textContent,/Review your trip/)
 assert.equal($('#wish').value,'Morning markets')
 assert.ok(!requests.some(([url])=>url==='/api/research'))
 await click(button('Find destinations'))
 assert.equal(requests.find(([url])=>url==='/api/research')[1].notes,'Morning markets')
 assert.equal(win.localStorage.length,0)
})
test('Wrong party, wrong dates, wrong currency and pre-tax rates cannot become totals',()=>{
 const q=defaults(),d={...iris,start:q.start,end:q.end}
 const offer={kind:'hotel',total:997,currency:q.currency,start:q.start,end:q.end,rooms:1,adults:2,origin:q.origin,destination:d.id}
 d.quotes=[{subtotal:true},{rooms:2},{adults:1},{end:shift(q.end,1)},{currency:'USD'},{destination:'DXB'}].map(v=>({...offer,...v}))
 assert.equal(costs(d,q).count,0)
 d.quotes.push(offer);d.entered={visa:'0',transfer:'55',transit:'120',flight:'1200',food:'400'}
 const c=costs(d,q);assert.ok(c.complete);assert.equal(c.total,2772)
 assert.equal(validate(q),undefined);assert.ok(validate({...q,passport:'A123456789'}))
})

test('Wego can be connected from a selected country independently of ChatGPT',async t=>{
 const {click,$,input,requests,button}=await render(t,{connected:false})
 await click('.mapTop button');await input($('.searchBox input'),'France');await click('.listRow')
 await click(button('Connect Wego'));await wait(1420)
 assert.match($('.costBox strong').textContent,/840/)
 assert.equal(requests.filter(r=>r[0]==='/api/quotes').length,1)
 assert.equal(requests.filter(r=>['/auth/login','/api/research'].includes(r[0])).length,0)
 await click('footer button');await click(button('Disconnect Wego'))
 assert.ok(requests.some(r=>r[0]==='/wego/logout'))
})

test('a failed search keeps the form, can retry, and opening a different country keeps the shortlist',async t=>{
 const {win,click,$,input,all,button,requests}=await render(t)
 const original=win.fetch
 const calls=[]
 win.fetch=async (url,init)=>{
  if(url==='/api/research'){
   calls.push(JSON.parse(init.body))
   if(calls.length===1)return Response.json({error:'Connection closed early.'},{status:502})
  }
  return original(url,init)
 }
 assert.equal($('#wish').value,'')
 await input($('[aria-label="Total budget"]'),'20000')
 await click('.whenLine');await input($('[aria-label="Flexible days"]'),'7');await click(button('Apply dates'))
 await click('.searchForm .primary')
 assert.match($('.researchFailure').textContent,/Connection closed early/)
 assert.equal($('[aria-label="Total budget"]').value,'20000')
 assert.equal(calls.length,1)
 await click(button('Try again'))
 assert.deepEqual(calls[1],calls[0])
 assert.equal($('.researchFailure'),null)
 assert.equal(all('.candidate').length,3)
 await click('.mapTop button');await input($('.searchBox input'),'ALA');await click('.listRow')
 assert.equal($('h2').textContent,'Almaty')
 assert.equal($('.costRow'),null)
 assert.equal(all('.flight-board .fare-searches a').length,3)
 assert.equal(all('.offers .chips a').length,2)
 await click(button('Shortlist'))
 assert.equal(all('.candidate').length,3)
 await click(button('Research again'))
 assert.equal(calls.at(-1).mode,'discover')
 assert.equal(requests.filter(([url])=>url==='/api/quotes').length,0)
})

test('passports refresh entry information without losing destination or manually entered flight',async t=>{
 const {chooseCountries,win,click,$,input,button,requests}=await render(t)
 await click(button('Browse destinations'))
 await input($('.searchBox input'),'NCE');await click('.listRow')
 assert.equal($('h2').textContent,'Nice')
 await input($('.manual input'),'1500')
 await click(button('Research prices'))
 assert.match($('.costBox strong').textContent,/1,550/)
 await click(button('Edit preferences'))
 await chooseCountries('jpn','can')
 await click('dialog .primary')
 assert.equal($('h2').textContent,'Nice')
 assert.equal($('.manual input').value,'1500')
 assert.match($('.costBox strong').textContent,/1,500/)
 assert.equal(win.sessionStorage.length,0)
 assert.equal(win.localStorage.length,0)
 await click(button('Research prices'))
 const request=requests.filter(([url])=>url==='/api/research').at(-1)[1]
 assert.equal(request.destination.id,'NCE')
 assert.equal(request.passport,'Japan')
 assert.equal(request.residence,'Canada')
})

test('date ranges show both years across New Year',()=>{
 assert.equal(range({start:'2026-12-26',end:'2027-01-26'}),'26 Dec 2026 – 26 Jan 2027')
 assert.equal(range({start:'2027-01-26',end:'2027-02-02'}),'26 Jan – 2 Feb 2027')
})

test('returning to a checked map destination keeps its research until preferences change',async t=>{
 const {chooseCountries,click,$,input,button,requests}=await render(t)
 const almaty=async()=>{await click('.mapTop button');await input($('.searchBox input'),'ALA');await click('.listRow')}
 await click('.searchForm .primary')
 await almaty()
 await click(button('Research prices'))
 assert.match($('.costBox strong').textContent,/50/)
 await click(button('Shortlist'))
 await almaty()
 assert.match($('.costBox strong').textContent,/50/)
 assert.equal(requests.filter(([url])=>url==='/api/research').length,2)
 await click(button('Edit preferences'));await chooseCountries('jpn','can');await click('dialog .primary')
 await click(button('Shortlist'));await almaty()
 assert.doesNotMatch($('.costBox strong').textContent,/50/)
})

test('a partner quote survives a public price check for the same dates',async t=>{
 const {click,$,input,button}=await render(t,{provider:true})
 await click('.mapTop button');await input($('.searchBox input'),'ALA');await click('.listRow')
 assert.match($('.costBox strong').textContent,/840/)
 await click(button('Research prices'))
 assert.match($('.costBox strong').textContent,/890/)
 assert.match($('.flight-board').textContent,/Google/)
})

test('unpriced comparisons offer direct next steps and completed checks stop awaiting prices',async t=>{
 const {win,click,$,button}=await render(t)
 const orig=win.fetch
 win.fetch=async(url,init)=>{
  if(url!=='/api/research')return orig(url,init)
  const q=JSON.parse(init.body)
  if(q.mode==='prices')return Response.json({quotes:[],costs:{},sources:[ref],note:'No exact rates were available.'})
  return Response.json({destinations:responseFor(q).destinations.map(d=>({...d,costs:{},weather:'Sunny'}))})
 }
 await click('.searchForm .primary');await click(button('Compare'))
 assert.match($('table').textContent,/No prices verified/)
 assert.match($('table').textContent,/Sunny/)
 assert.doesNotMatch($('table').textContent,/Hotel stay/)
 await click('table thead button')
 await click(button('Research prices'))
 assert.equal($('.costBox strong').textContent,'No verified total')
 assert.match($('.costBox').textContent,/No exact rates/)
})

test('auto-check uses exact dates, skips quick fly-bys and cannot overwrite another city or new manual totals',async t=>{
 const {win,click,$,input,button}=await render(t)
 const orig=win.fetch, bodies=[]
 let release
 win.fetch=async(url,init)=>{
  if(url!=='/api/research')return orig(url,init)
  bodies.push(JSON.parse(init.body))
  return new Promise(resolve=>{release=()=>resolve(Response.json({sources:[ref],quotes:[],weather:'Dry',costs:{food:{total:300,note:'Rate',estimated:true,url:ref.url}}}))})
 }
 const findCity=async code=>{await click('.mapTop button');await input($('.searchBox input'),code);await click('.listRow')}
 await findCity('ALA');await findCity('NCE')
 await input($('.manual input'),'420')
 await wait(1350)
 assert.equal(bodies.length,1);assert.equal(bodies[0].destination.id,'NCE')
 assert.equal(bodies[0].flex,0);assert.ok(!('timing' in bodies[0]))
 await findCity('BKK')
 release();await wait(50)
 assert.equal($('h2').textContent,'Bangkok')
 await findCity('NCE')
 assert.match($('.costBox strong').textContent,/720/)
 await wait(1320)
 assert.equal(bodies.length,1)
})
test('the map research switch persists and prevents an automatic plan request',async t=>{
 const {click,input,$,requests}=await render(t)
 await click('.checkSwitch')
 assert.equal($('.checkSwitch').getAttribute('aria-checked'),'false')
 await click('.mapTop button');await input($('.searchBox input'),'HKT');await click('.listRow')
 await wait(1350)
 assert.equal(requests.filter(([url])=>url==='/api/research').length,0)
 assert.equal($('h2').textContent,'Phuket')
})

test('flexible departure brief, gallery and 3D handoff for the chosen destination',async t=>{
 const {win,click,input,$,button,requests}=await render(t)
 const messages=[]
 win.webkit={messageHandlers:{tripsFlyover:{postMessage:p=>messages.push(p)}}}
 await click('.whenLine');await click(button('Flexible'));await click('[aria-label="Longer stay"]')
 await click(button('Apply dates'))
 await click(button('Review AI brief'));assert.match($('.brief').textContent,/14 nights/)
 await click(button('Start research'))
 const body=requests.find(([url])=>url==='/api/research')[1]
 assert.equal(body.timing.nights,14)
 assert.equal(body.timing.unit,'weeks')
 await click('.cardOpen')
 await click('.mapLaunch')
 assert.deepEqual({...messages[0]},{name:'Paris',country:'France',lat:iris.lat,lng:iris.lng})
 await click('.heroType button')
 await click('[aria-label="Next place"]')
 assert.equal($('.scenicText h3').textContent,'France')
 await click('.sheetTitle .circle')
 await click(button('Research prices'))
 const checked=requests.filter(([url])=>url==='/api/research').at(-1)[1]
 assert.equal(checked.flex,0);assert.equal(checked.timing,undefined)
})

test('unit prices scale to occupancy and nights and clearing the entry restores the sourced amount',async t=>{
 const {click,input,$,button}=await render(t,{provider:true,connected:false})
 await click('.mapTop button');await input($('.searchBox input'),'ALA');await click('.listRow')
 await input($('#manual-flight'),'1100')
 await input($('[aria-label="Return flights unit"]'),'unit')
 await input($('#manual-hotel'),'200')
 await input($('[aria-label="Hotel stay unit"]'),'unit')
 assert.match($('.costBox strong').textContent,/3,600/)
 await input($('#manual-flight'),'')
 assert.match($('.costBox strong').textContent,/2,240/)
})

test('shortlist remembers countries across a change of departure, excludes repeats on request and can reset',async t=>{
 const {click,$,button,requests}=await render(t)
 const calls=()=>requests.filter(([u])=>u==='/api/research').map(([,b])=>b)
 await click(button('Find destinations'))
 assert.equal(calls()[0].origin,'CCU')
 await click(button('New countries'))
 assert.equal(calls()[1].alternatives,true)
 assert.equal(calls()[1].recentDestinations.length,3)
 await click(button('Edit search'))
 await click(button('Flying from'))
 await click(button('DXB'))
 await click(button('Find destinations'))
 assert.equal(calls()[2].origin,'DXB')
 assert.equal(calls()[2].recentDestinations[0].country,'France')
 assert.equal(calls()[2].alternatives,false)
 await click(button('Edit search'))
 await click(button('Reset history'))
 assert.ok(!$('.memoryLine'))
})
test('context is opt in, previewable and removable, and expiry does not re-enable it',async t=>{
 const writes=new Map()
 const {click,input,$,button,requests,win}=await render(t,{vault:async ({action,key,value})=>{
  if(action==='load')return {}
  writes.set(key,value)
  return true
 }})
 await input($('#wish'),'Private draft notes')
 const toggle='[aria-label="Use personal context"]'
 await click('.prefsButton')
 assert.equal($(toggle).getAttribute('aria-checked'),'false')
 await click(toggle)
 await input($('[aria-label="Personal travel context"]'),'Independent small hotels')
 await click('dialog .primary')
 await click(button('Review AI brief'))
 assert.match($('.brief').textContent,/Independent small hotels/)
 assert.doesNotMatch($('[aria-label="Travel brief to copy"]').value,/Independent small hotels|Private draft notes/)
 await click(button('Start research'))
 assert.equal(requests.find(([u])=>u==='/api/research')[1].personalContext,'Independent small hotels')
 await click('.keepPlace')
 assert.doesNotMatch(writes.get('trips.v3.saved.'+accountID),/Independent small hotels|Private draft notes/)
 assert.doesNotMatch(writes.get('trips.v3.prefs.'+accountID),/Private draft notes/)
 assert.match(writes.get('trips.v3.prefs.'+accountID),/Independent small hotels/)
 assert.equal(win.localStorage.length,0)
 assert.equal(win.sessionStorage.length,0)
 await click('.prefsButton');await click(toggle);await click('dialog .primary')
 await click(button('Research again'))
 assert.equal(requests.filter(([u])=>u==='/api/research').at(-1)[1].personalContext,undefined)
})
test('an itinerary is available on first read, walk gets only the city and stops, entry research is independent',async t=>{
 const {chooseCountries,win,click,$,button,requests}=await render(t)
 const messages=[],calls=[]
 win.webkit={messageHandlers:{tripsFlyover:{postMessage:p=>messages.push(p)}}}
 const old=win.fetch
 win.fetch=async(u,init)=>{
  if(u!=='/api/research')return old(u,init)
  const b=JSON.parse(init.body);calls.push(b)
  if(b.mode==='entry')return Response.json({visa:'Confirm documents before departure',entryStatus:'check',costs:{},sources:[]})
  const d=responseFor(b).destinations[0]
  return Response.json({destinations:[{...d,planKind:'itinerary',days:[{date:b.start,end:b.end,title:'Left Bank',activities:['Walk the river'],places:['Notre-Dame']}]}]})
 }
 await click('.prefsButton');await chooseCountries('jpn','can');await click('dialog .primary')
 await click(button('Find destinations'));await click('.cardOpen')
 assert.match($('.heroType').textContent,/🇫🇷France/)
 await click(button('Itinerary'));assert.ok($('.dayPlan').textContent.includes('Walk the river'))
 assert.equal(calls.length,1)
 await click('.heroType .walkLaunch')
 assert.deepEqual(JSON.parse(JSON.stringify(messages[0])),{lat:iris.lat,lng:iris.lng,name:'Paris',country:'France',mode:'walk',sights:['Seine']})
 await click(button('Entry'));await click(button('Check entry rules'))
 assert.equal(calls[1].mode,'entry')
 assert.equal(calls[1].residence,'Canada')
 assert.match($('.admission').textContent,/Confirm documents/)
 await click(button('Itinerary'))
 assert.ok($('.dayPlan'))
 assert.ok(!requests.some(([url])=>url==='/api/quotes'))
})

test('the travel brief can be copied independently and there is no local quota lookup',async t=>{
 const {win,click,$,button,input,requests}=await render(t,{provider:true})
 await input($('#wish'),'Morning markets')
 await click(button('Review AI brief'))
 let copied
 Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text}}})
 await click(button('Copy travel brief'))
 assert.match($('.brief').textContent,/Morning markets/)
 assert.doesNotMatch(copied,/Morning markets/)
 assert.match(copied,/Kolkata/)
 assert.equal(copied,$('[aria-label="Travel brief to copy"]').value)
 await click('.sheetTitle .circle')
 await click('.login')
 assert.equal($('dialog a').href,'https://chatgpt.com/settings/usage')
 assert.doesNotMatch($('dialog').textContent,/Trips research allowance|searches left/i)
 await click('.sheetTitle .circle')
 assert.ok(!requests.some(([url])=>url==='/api/research'||url==='/api/usage'))
})

test('search and automatic map work continue beyond the former daily and minute caps',async t=>{
 const {click,$,button,input,requests}=await render(t)
 const searches=()=>requests.filter(([url])=>url==='/api/research')
 await click(button('Find destinations'))
 for(let expected=1;expected<=21;expected++){
  await waitUntil(()=>searches().length===expected&&button('Research again')?.disabled===false)
  if(expected<21)await click(button('Research again'))
 }
 assert.equal(searches().length,21)
 await click('.mapTop button');await input($('.searchBox input'),'ALA');await click('.listRow')
 await waitUntil(()=>searches().length>=22)
 const calls=searches()
 assert.equal(calls.length,22)
 assert.equal(calls.at(-1)[1].destination.id,'ALA')
 assert.equal($('.usageNotice,.usageCount'),null)
 assert.ok(!requests.some(([url])=>url==='/api/usage'))
})
test('ChatGPT refusal shows one wait hint and the plan link, without auto retry or a local hold',async t=>{
 const {win,click,$,button}=await render(t)
 const fetch=win.fetch
 let calls=0
 win.fetch=async(url,init)=>{
  if(url!=='/api/research'||++calls>1)return fetch(url,init)
  return Response.json({error:'ChatGPT received too many requests.'},{status:429,headers:{'retry-after':'1'}})
 }
 await click(button('Find destinations'))
 const failure=$('.researchFailure')
 assert.match(failure.textContent,/ChatGPT received too many requests. Try again in 1 second./)
 assert.equal(failure.textContent.match(/Try again/g).length,1)
 assert.equal(failure.querySelector('a').href,'https://chatgpt.com/settings/usage')
 assert.ok(!button('Find destinations').disabled)
 await wait(1150)
 assert.equal(calls,1)
 await click(button('Find destinations'))
 assert.equal(calls,2)
 assert.ok($('.candidate'))
 assert.equal($('.researchFailure'),null)
})
test('background refusal cancels queued automatic research without blocking an explicit next check',async t=>{
 const {win,click,$,input,button}=await render(t)
 const fetch=win.fetch
 let finish,calls=0
 win.fetch=async(url,init)=>{
  if(url!=='/api/research'||++calls>1)return fetch(url,init)
  return new Promise(resolve=>{finish=()=>resolve(Response.json({error:'ChatGPT reported a plan limit.'},{status:429}))})
 }
 const city=async id=>{await click('.mapTop button');await input($('.searchBox input'),id);await click('.listRow')}
 await city('ALA')
 await click(button('Research prices'))
 await city('BKK')
 assert.ok($('.checking'))
 finish()
 await wait(1350)
 assert.equal(calls,1)
 assert.equal($('.checking .alertText').textContent,'ChatGPT reported a plan limit.')
 assert.equal($('.checking a').href,'https://chatgpt.com/settings/usage')
 await click(button('Research prices'))
 assert.equal(calls,2)
 assert.equal($('.checking a'),null)
})

test('Vault loads before render, failed writes alert and leave the profile in memory',async t=>{
 const events=[]
 const {click,win,input,$,button}=await render(t,{vault:async ({action,key})=>{
  events.push(action)
  if(action==='load'){
   await wait(60)
   return {['trips.v3.prefs.'+accountID]:JSON.stringify({passport:'Canada',residence:'Canada'})}
  }
  return false
 }})
 assert.match($('.preference').textContent,/Canada passport/)
 assert.ok(!$('.storageNotice'))
 await click('.prefsButton')
 assert.match($('dialog').textContent,/Encrypted on this Mac/)
 await input($('[name="passport"]'),'India')
 await click('dialog .primary')
 assert.match($('.storageNotice[role="alert"]').textContent,/Encrypted storage unavailable/)
 assert.match($('.preference').textContent,/India passport/)
 await click(button('Find destinations'))
 assert.deepEqual(events,['load','set'])
 assert.equal(win.localStorage.length,0)
 assert.equal(win.sessionStorage.length,0)
})
test('Browser reports and removes old plaintext data only after explicit confirmation',async t=>{
 const key='trips.v3.prefs.local'
 const {click,win,$,button,requests}=await render(t,{desktop:false,connected:false,prepare(win){
  win.localStorage.setItem(key,JSON.stringify({passport:'Canada',residence:'Canada'}))
  win.localStorage.setItem('other-app','leave alone')
  win.sessionStorage.setItem('trips.v3.intent',JSON.stringify({mode:'discover',expires:Date.now()+50000}))
 }})
 assert.match($('.storageNotice').textContent,/unencrypted Trips data/)
 assert.doesNotMatch($('.preference').textContent,/Canada/)
 await click(button('Review removal'))
 await click(button('Cancel'))
 assert.ok(win.localStorage.getItem(key))
 await click(button('Review removal'))
 await click(button('Delete old data'))
 assert.equal(win.localStorage.getItem(key),null)
 assert.equal(win.localStorage.getItem('other-app'),'leave alone')
 assert.equal(win.sessionStorage.length,0)
 assert.match($('.storageNotice').textContent,/Temporary session/)
 assert.doesNotMatch($('.storageNotice').textContent,/unencrypted Trips data/)
 assert.ok(!requests.some(([url])=>url==='/api/research'))
})
test('Copy trip requires a preview and an explicit click, never saves a file',async t=>{
 const {win,click,$,button,input}=await render(t)
 let copied
 Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text}}})
 await input($('#wish'),'Private plans')
 await click(button('Find destinations'))
 await click('.cardBody')
 await click(button('Itinerary'));await click(button('Create itinerary'))
 await click('[aria-label="Copy trip"]')
 assert.equal(copied,undefined)
 assert.equal($('a[download]'),null)
 assert.match($('dialog').textContent,/clipboard history/)
 const preview=$('dialog textarea').value
 assert.match(preview,/Walk the river/)
 assert.doesNotMatch(preview,/Private plans|https:/)
 await click(button('Copy to clipboard'))
 assert.equal(copied,preview)
})

test('Saved preserves a running planner. A second draft queues independently and both searches can be reopened.',async t=>{
 const {win,click,$,all,input,button}=await render(t)
 const original=win.fetch,started=[]
 win.fetch=async(url,init)=>{
  if(url!=='/api/research')return original(url,init)
  const body=JSON.parse(init.body)
  return new Promise(resolve=>started.push({body,signal:init.signal,finish:()=>{
   const payload=responseFor(body)
   payload.destinations[0].why=body.notes
   resolve(Response.json(payload))
  }}))
 }
 await input($('#wish'),'Forest trails')
 await click(button('Find destinations'))
 assert.equal(started.length,1)
 await click($('nav button:nth-child(2)'))
 assert.match($('.panel').textContent,/Saved trips/)
 await click($('nav button'))
 assert.equal($('#wish').value,'Forest trails')
 assert.ok($('.searchProgress'))
 assert.equal(started[0].signal.aborted,false)
 await input($('#wish'),'Night markets')
 await click(button('Flying from'))
 await click(button('DXB'))
 await click(button('Find destinations'))
 assert.equal(started.length,1)
 assert.match($('.searchProgress').textContent,/Queued/)
 await click('.activityButton')
 assert.equal(all('.activityRow').length,2)
 assert.match($('.searchActivity').textContent,/Running/)
 assert.match($('.searchActivity').textContent,/Queued/)
 await click('.sheetTitle .circle')
 started[0].finish()
 await waitUntil(()=>started.length===2)
 assert.equal(started[0].body.notes,'Forest trails')
 assert.equal(started[1].body.notes,'Night markets')
 assert.equal(started[1].body.origin,'DXB')
 await click($('nav button:nth-child(2)'))
 started[1].finish()
 await waitUntil(()=>!$('.activityCount'))
 assert.match($('.panel').textContent,/Saved trips/)
 await click($('nav button'))
 assert.match($('.cardBody').textContent,/Night markets/)
 await click('.activityButton')
 await click(all('.activityOpen').find(b=>b.textContent.includes('CCU')))
 assert.match($('.cardBody').textContent,/Forest trails/)
 await click('.cardBody')
 await input($('#manual-flight'),'1730')
 await click($('nav button:nth-child(2)'))
 await click($('nav button'))
 assert.equal($('#manual-flight').value,'1730')
 assert.equal(started.length,2)
})

test('Narrow search history starts another plan and lets you switch, cancel and remove only the queued search',async t=>{
 const {win,click,$,all,input,button}=await render(t,{mobile:true})
 const original=win.fetch,started=[]
 win.fetch=async(url,init)=>{
  if(url!=='/api/research')return original(url,init)
  const query=JSON.parse(init.body)
  return new Promise(resolve=>started.push({signal:init.signal,finish:()=>resolve(Response.json(responseFor(query)))}))
 }
 await input($('#wish'),'Coastal walks')
 await click(button('Find destinations'))
 await click('.activityButton')
 const create=$('dialog .activityNew')
 assert.ok(create?.closest('.sheetTitle'),'Keep the action in the title area, separate from the history explanation')
 assert.ok($('dialog .activityHint')?.closest('.searchActivity'))
 assert.match(create.textContent,/New search/)
 assert.equal(create.disabled,false)
 await click(create)
 assert.equal($('dialog'),null)
 assert.equal($('.searchProgress'),null)
 await click(button('Flying from'))
 await click(button('DXB'))
 await input($('#wish'),'City lights')
 await click(button('Find destinations'))
 await click('.activityButton')
 const row=origin=>all('dialog .activityRow').find(item=>item.querySelector('.activityOpen').textContent.includes(origin))
 assert.equal(all('.activityRow').length,2)
 assert.match(row('CCU').textContent,/Running/)
 assert.match(row('DXB').textContent,/Queued #1/)
 assert.equal($('dialog [aria-label^="Remove search"]'),null)
 await click(row('CCU').querySelector('.activityOpen'))
 assert.equal($('#wish').value,'Coastal walks')
 await click('.activityButton')
 assert.ok(row('CCU').querySelector('.activityOpen[aria-current=true]'))
 await click($('dialog [aria-label="Close"]'))
 assert.equal($('dialog'),null)
 assert.equal($('.activityCount').textContent,'2')
 await click('.activityButton')
 await click(row('DXB').querySelector('.activityTask button[aria-label^="Cancel "]'))
 assert.match(row('DXB').textContent,/Cancelled/)
 assert.equal($('.activityCount').textContent,'1')
 await click(row('DXB').querySelector('[aria-label^="Remove search "]'))
 assert.equal(all('.activityRow').length,1)
 assert.equal(started[0].signal.aborted,false)
 started[0].finish()
 await waitUntil(()=>!$('.activityCount'))
 assert.equal(started.length,1)
 assert.match(row('CCU').textContent,/Paris/)
 await click(row('CCU').querySelector('.activityOpen'))
 assert.equal($('.cardOpen h3').textContent,'Paris')
})

test('A previous account’s queued research and late replies are discarded on logout',async t=>{
 const {win,click,$,input,button}=await render(t)
 const original=win.fetch,started=[]
 win.fetch=async(url,init)=>url==='/api/research'?new Promise(resolve=>started.push({signal:init.signal,resolve})):original(url,init)
 await input($('#wish'),'Initial request')
 await click(button('Find destinations'))
 await input($('#wish'),'Second request')
 await click(button('Find destinations'))
 await click('.login')
 await click(button('Sign out'))
 assert.equal(started[0].signal.aborted,true)
 started[0].resolve(Response.json(responseFor(defaults())))
 await wait(60)
 assert.equal(started.length,1)
 assert.equal($('#wish').value,'')
 assert.equal($('.candidate'),null)
 await click('.activityButton')
 assert.equal($('.activityCount'),null)
 assert.doesNotMatch($('.searchActivity').textContent,/Running|Queued|Ready/)
})

test('New countries appends unique options while retaining earlier manual prices and itinerary state',async t=>{
 const {win,click,$,input,button,all}=await render(t)
 const original=win.fetch
 win.fetch=async(url,init)=>{
  if(url!=='/api/research')return original(url,init)
  const body=JSON.parse(init.body)
  if(!body.alternatives)return original(url,init)
  const payload=responseFor(body)
  payload.destinations.push({...payload.destinations[0],name:'Osaka',id:'KIX',country:'Japan'})
  return Response.json(payload)
 }
 await click(button('Find destinations'))
 await click('.cardBody')
 await input($('#manual-flight'),'1999')
 await click(button('Itinerary'))
 await click(button('Create itinerary'))
 await click(button('Shortlist'))
 await click(button('New countries'))
 assert.equal(all('.candidate').length,4)
 assert.match($('.shortlist').textContent,/Osaka/)
 await click('.cardBody')
 await click(button('Costs'))
 assert.equal($('#manual-flight').value,'1999')
 await click(button('Itinerary'))
 assert.match($('.dayPlan').textContent,/Walk the river/)
})

test('A running itinerary finishes in Saved and restores the open tab, price edits and sort order',async t=>{
 const {win,click,$,input,button}=await render(t)
 const original=win.fetch
 let finish
 win.fetch=async(url,init)=>{
  if(url!=='/api/research'||JSON.parse(init.body).mode!=='itinerary')return original(url,init)
  return new Promise(resolve=>{finish=()=>resolve(original(url,init))})
 }
 await click(button('Find destinations'))
 await input($('[aria-label="Sort destinations"]'),'coverage')
 await click('.cardBody')
 await input($('#manual-flight'),'1730')
 await click('[aria-label="Save trip"]')
 await click(button('Itinerary'))
 await click(button('Create itinerary'))
 await click($('nav button:nth-child(2)'))
 await click('.saved button')
 finish()
 await waitUntil(()=>!$('.activityCount'))
 await click(button('Itinerary'))
 assert.match($('.dayPlan').textContent,/Walk the river/)
 await click($('nav button'))
 assert.match($('.dayPlan').textContent,/Walk the river/)
 await click(button('Costs'))
 assert.equal($('#manual-flight').value,'1730')
 await click(button('Shortlist'))
 assert.equal($('[aria-label="Sort destinations"]').value,'coverage')
})

test('fare comparison shows supplier schedules, protects the party total and limits incomplete options',async t=>{
 const {win,click,input,$,all,button}=await render(t,{provider:true,connected:false})
 const original=win.fetch
 win.fetch=async(url,init)=>{
  if(url!=='/api/quotes')return original(url,init)
  const v=JSON.parse(init.body)
  const legs=[{from:v.origin,to:v.destination,departure:v.start+'T08:20',arrival:v.start+'T18:30',minutes:840,stops:1,airlines:['Sample Air']},
   {from:v.destination,to:v.origin,departure:v.end+'T21:30',arrival:shift(v.end,1)+'T10:50',minutes:810,stops:1,airlines:['Sample Air']}]
  const fare={...v,legs,id:'1',kind:'flight',sourceType:'supplier',provider:'Wego',airlines:['Sample Air'],seller:'Sample Agent',
   checkedAt:new Date().toISOString(),total:4560,url:'https://www.wego.com/flights/ccu/cdg/cheapest-flights-from-a-to-b'}
  const previews=Array.from({length:50},(_,i)=>({...fare,id:'preview'+i,partial:true,total:2000+i,legs:legs.slice(0,1)}))
  return Response.json({quotes:[...previews,fare,{...fare,id:'2',total:4990,seller:'Second Agent',legs:legs.map(l=>({...l,stops:0}))}],links:[],sources:[]})
 }
 await click('.mapTop button');await input($('.searchBox input'),'France');await click('.listRow')
 assert.equal(all('.flight-board > .fare').length,2)
 assert.equal(all('.fare-previews .fare').length,3)
 assert.equal(all('.fare-previews .fare-actions button').length,0)
 assert.equal(all('a[href*="cheapest-flights-"]').length,0)
 assert.match($('.flight-board').textContent,/Sample Agent/)
 assert.match($('.flight-board').textContent,/08:20/)
 assert.equal($('.fare-leg sup').textContent,'+1')
 assert.match($('.costBox strong').textContent,/4,560/)
 await input($('.fare-sort select'),'stops')
 assert.match($('.flight-board > .fare').textContent,/Second Agent/)
 await click(button('Use total'))
 assert.match($('.costBox strong').textContent,/4,990/)
 assert.equal($('.manual input').value,'4990')
 await click(button('Clear total'))
 assert.match($('.costBox strong').textContent,/4,560/)
 await input($('.fare-filter'),'Seller Second Agent')
 assert.equal(all('.flight-board > .fare').length,1)
 assert.equal(all('.fare-previews .fare').length,0)
})

// Defer the two flight endpoints independently, even after abort, so a late
// supplier response can actually race a subsequent search in these tests.
async function flightScreen(t,{provider=true,mobile=false}={}){
 const prefs={passport:'Canada',residence:'Spain',usePersonalContext:true,personalContext:'Private profile'}
 const ui=await render(t,{provider,mobile,vault:async({action})=>action==='load'?{['trips.v3.prefs.'+accountID]:JSON.stringify(prefs)}:true})
 const {win,click,button,$,input}=ui
 const original=win.fetch,calls=[]
 win.fetch=async(url,init)=>{
  if(url==='/api/flights/public')return Response.json({quotes:[],sources:[]})
  if(!['/api/flights','/api/flights/research'].includes(url))return original(url,init)
  return new Promise(resolve=>calls.push({url,method:init.method,body:JSON.parse(init.body),signal:init.signal,
   finish:(quotes=[])=>resolve(Response.json({quotes,sources:[],links:[]}))}))
 }
 const airport=async(side,code)=>{
  await click('[aria-label="'+side+' airport"]')
  await input($('.searchBox input'),code)
  assert.equal($('.listRow b').textContent,code)
  await click('.listRow')
 }
 await input($('#wish'),'Planner only')
 await click(button('Flights'))
 assert.ok($('.flight-explorer'))
 await airport('Arrival','CDG')
 await input($('[aria-label="Flight currency"]'),'USD')
 await input($('[aria-label="Flight travellers"]'),'3')
 return {...ui,calls,airport}
}

function flightQuote(q,seller,total){
 const legs=[{from:q.origin,to:q.destination,departure:q.start+'T08:20',arrival:q.start+'T18:30',minutes:610,stops:1},
  {from:q.destination,to:q.origin,departure:q.end+'T10:30',arrival:q.end+'T19:30',minutes:540,stops:0}]
 return {...q,legs,id:seller,kind:'flight',sourceType:'supplier',provider:'Wego',airlines:['Sample Air'],seller,
  checkedAt:new Date().toISOString(),total,perAdult:total/q.adults,url:'https://www.wego.com/flights'}
}

test('Flights opens regional supplier searches on mobile without a provider or automatic research',async t=>{
 const {$,all,airport,input,calls,requests}=await flightScreen(t,{provider:false,mobile:true})
 const checkSites=(from,market,suffix)=>{
  const urls=all('.flight-sites a').map(a=>new URL(a.href))
  const site=host=>urls.find(u=>u.hostname==='www.'+host)
  const google=site('google.com'),sky=site('skyscanner.'+suffix),wego=site('wego.'+suffix)
  assert.ok(google&&sky&&wego,urls.map(u=>u.hostname).join(', '))
  assert.equal(google.searchParams.get('gl'),market)
  assert.match(Buffer.from(google.searchParams.get('tfs'),'base64url').toString('latin1'),new RegExp(from+'.*CDG[^]*@\x01@\x01@\x01'))
  assert.equal(google.searchParams.get('curr'),'USD')
  assert.ok(sky.pathname.startsWith('/transport/flights/'+from.toLowerCase()+'/cdg/'))
  assert.equal(sky.searchParams.get('market'),market)
  assert.equal(wego.pathname,'/flights')
  assert.equal(wego.searchParams.get('from'),from)
  assert.equal(wego.searchParams.get('to'),'CDG')
  for(const site of [sky,wego]){
   assert.equal(site.searchParams.get('adults'),'3')
   assert.equal(site.searchParams.get('currency'),'USD')
  }
 }
 assert.equal($('[aria-label="Booking market"]').value,'')
 checkSites('CCU','IN','co.in')
 await airport('Departure','DXB')
 checkSites('DXB','AE','ae')
 await input($('[aria-label="Booking market"]'),'IN')
 checkSites('DXB','IN','co.in')
 assert.equal(calls.length,0)
 assert.deepEqual(requests.map(([url])=>url).sort(),['/api/providers','/auth/status'])
})

test('Flights keeps a pending comparison across Saved, ranks party totals and shares only flight fields on opt-in',async t=>{
 const {$,button,click,calls,requests}=await flightScreen(t)
 await click(button('Compare fares'))
 assert.equal(calls.length,1)
 const compare=calls[0]
 assert.equal(compare.url,'/api/flights')
 assert.equal(compare.method,'POST')
 const {start,end,scan,...route}=compare.body
 assert.ok(start&&end>start)
 assert.ok(scan===undefined||scan===false)
 assert.deepEqual(route,{origin:'CCU',destination:'CDG',city:'Paris',country:'France',currency:'USD',adults:3,market:'IN',tripType:'return'})
 await click(button('Saved'))
 assert.match($('.panel').textContent,/Saved trips/)
 assert.ok(!compare.signal?.aborted)
 compare.finish([flightQuote(compare.body,'Second Agent',2490),flightQuote(compare.body,'Best Agent',1980)])
 await click(button('Flights'))
 await waitUntil(()=>$('.flight-board .fare'))
 assert.match($('.flight-board .fare').textContent,/Best Agent/)
 assert.match($('.flight-board .fare strong').textContent,/1,980/)
 assert.match($('.flight-board .fare').textContent,/3 adults/)
 assert.equal(calls.length,1)
 await click(button('Research with ChatGPT'))
 assert.equal(calls.length,2)
 assert.equal(calls[1].method,'POST')
 assert.equal(calls[1].url,'/api/flights/research')
 assert.deepEqual(calls[1].body,compare.body)
 calls[1].finish()
 assert.deepEqual(requests.map(([url])=>url).sort(),['/api/providers','/auth/status'])
})

test('Flights ignores late supplier replies when the same route is compared in a different market',async t=>{
 const {$,button,click,input,airport,calls}=await flightScreen(t)
 await airport('Departure','DXB')
 await click(button('Compare fares'))
 assert.equal(calls[0].body.market,'AE')
 await input($('[aria-label="Booking market"]'),'IN')
 await click(button('Compare fares'))
 assert.deepEqual(calls[1].body,{...calls[0].body,market:'IN'})
 calls[1].finish([flightQuote(calls[1].body,'Current seller',2100)])
 await waitUntil(()=>$('.flight-board .fare')?.textContent.includes('Current seller'))
 calls[0].finish([flightQuote(calls[0].body,'Stale seller',900)])
 await wait(40)
 assert.match($('.flight-board').textContent,/Current seller/)
 assert.doesNotMatch($('.flight-board').textContent,/Stale seller/)
})

test('a four-week flexible search defaults to regional stays and supports an explicit single base',async t=>{
 const {click,button,$,input,requests}=await render(t)
 assert.equal($('.stayStyle'),null)
 await click('.whenLine')
 await click(button('Flexible'))
 for(let i=0;i<3;i++)await click('[aria-label="Longer stay"]')
 await click(button('Apply dates'))
 const style=$('[aria-label="Route style"]')
 assert.equal(style.value,'weekly')
 await input(style,'one')
 await click(button('Review AI brief'))
 assert.match($('.brief').textContent,/Stay in one place/)
 await click(button('Start research'))
 const search=requests.find(([url])=>url==='/api/research')[1]
 assert.equal(search.routeStyle,'one')
 assert.equal(search.timing.nights,28)
})

test('Long stays lead with routes. Sorting by trip total keeps cheaper incomplete subtotals last.',async t=>{
 const {win,$,all,click,input,button}=await render(t,{provider:true})
 assert.equal($('footer button').textContent,'1 price connection')
 const original=win.fetch
 win.fetch=async(url,init)=>{
  if(url!=='/api/research')return original(url,init)
  const q=JSON.parse(init.body)
  const payload=responseFor(q)
  const [incomplete,single,tour]=payload.destinations
  incomplete.costs={food:{total:10,estimated:true}}
  const costs=flight=>Object.fromEntries(Object.entries({flight,hotel:500,food:180,transfer:40,transit:50,visa:0}).map(([k,total])=>[k,{total,estimated:true}]))
  single.costs=costs(200)
  tour.costs={...costs(500),intercity:{total:45,estimated:true}}
  tour.route={returnAirport:'LIS',bases:[{name:'Lisbon',nights:7,start:q.start,end:shift(q.start,7)},{name:'Porto',nights:7,start:shift(q.start,7),end:q.end}]}
  return Response.json(payload)
 }
 await click('.whenLine')
 await input($('input[aria-label="Return date"]'),shift(defaults().start,14))
 await click(button('Apply dates'))
 await click(button('Find destinations'))
 const order=$('[aria-label="Sort destinations"]')
 const names=()=>all('.cardOpen h3').map(el=>el.textContent)
 assert.equal(order.value,'tours')
 assert.deepEqual(names(),['Lisbon','Paris','San Juan'])
 await input(order,'total')
 assert.deepEqual(names(),['San Juan','Lisbon','Paris'])
 await click($('nav button:nth-child(2)'));await click($('nav button'))
 assert.equal($('[aria-label="Sort destinations"]').value,'total')
 await input($('[aria-label="Sort destinations"]'),'fit')
 assert.deepEqual(names(),['Paris','San Juan','Lisbon'])
})

test('a matrix follows the cheapest fare until a date is pinned, even across views',async t=>{
 const {click,input,calls,button,$,all}=await flightScreen(t)
 await input($('[aria-label="Departure flexibility"]'),'around')
 await input($('[aria-label="Return flexibility"]'),'around')
 assert.equal(all('.flight-grid td button').length,49)
 await click(button('Scan 49 date options'))
 assert.equal(calls.length,2)
 assert.equal(calls[0].body.scan,true)
 const first=flightQuote(calls[0].body,'First',1900)
 first.legs[0].stops=0
 calls[0].finish([first])
 calls[1].finish([flightQuote(calls[1].body,'Best',1200)])
 await waitUntil(()=>$('.flight-low')?.textContent.includes('Best'))
 const cell=()=>$('.flight-grid [aria-pressed=true]')
 assert.equal(cell().textContent,'1,200Lowest')
 await click('[aria-label="Direct flights only"]')
 assert.equal(cell().textContent,'1,900Lowest')
 assert.match($('.flight-low').textContent,/First/)
 assert.match($('.fx-site.quoted').textContent,/1,900/)
 assert.ok(!all('.flight-grid td button').some(el=>el.textContent.includes('1,200')))
 await click('[aria-label="Direct flights only"]')
 assert.equal(cell().textContent,'1,200Lowest')
 // The queue prioritizes the selected day. Network order need not match
 // chronological order, so pin the flight by its itinerary dates.
 await click(all('.flight-grid td button').find(el=>el.getAttribute('aria-label').startsWith(first.start+' · '+first.end)))
 assert.equal(cell().textContent,'1,900')
 await click(button('Saved'));await click(button('Flights'))
 assert.equal(cell().textContent,'1,900')
 await click($('.flight-low'))
 assert.equal(cell().textContent,'1,200Lowest')
 await click($('.scan-progress button'))
 assert.ok(calls.slice(2).every(c=>c.signal.aborted))
 await click(button('One way'))
 assert.equal(all('.flight-grid td button').length,7)
 assert.equal($('[aria-label="Return date"]'),null)
 await click(button('Research with ChatGPT'))
 const web=calls.at(-1)
 assert.equal(web.body.trips.length,7)
 assert.ok(web.body.trips.every(v=>v.tripType==='oneway'&&!v.end))
 web.finish()
})
test('native updater is shown only with its isolated bridge and reflects progress',async t=>{
 const {$,doc}=await render(t)
 assert.equal($('.downloadTrips'),null)
 for(const [phase,name] of [['idle','Check for updates and download'],['checking','Cancel update check'],['downloading','Cancel update download'],['unavailable','Update service unavailable']]){
  doc.documentElement.dataset.tripsUpdate=phase
  await waitUntil(()=>$('footer .downloadTrips')?.getAttribute('aria-label')===name)
  assert.equal($('footer .downloadTrips').disabled,phase==='unavailable')
 }
})

test('no-key flight comparison filters nearby arrivals, matches sellers and retains choices across Saved',async t=>{
 const {$,all,win,click,input,button,airport,calls}=await flightScreen(t,{provider:false})
 await airport('Arrival','DXB')
 await click(button('One way'))
 await input($('[aria-label="Flight currency"]'),'AED')
 await input($('[aria-label="Flight travellers"]'),'2')
 const near='[aria-label="Add nearby arrival airports"]',direct='[aria-label="Direct flights only"]'
 const sky=()=>new URL($('.flight-sites a[href*="skyscanner"]').href)
 const prev=win.fetch,sent=[]
 win.fetch=async (url,init)=>{
  if(url!=='/api/flights/public')return prev(url,init)
  const {provider,...q}=JSON.parse(init.body)
  sent.push({provider,...q})
  const wego=provider==='wego'
  const quote=(total,to,departure,via=[])=>{
   const carrier=to==='AUH'?'EY':'EK',airlines=[carrier==='EY'?'Etihad Airways':'Emirates']
   return {...flightQuote(q,wego?'Sample Agent':'',total),sourceType:'public',provider:wego?'Wego':'Google',
    url:wego?'https://www.wego.com/flights':'https://www.google.com/travel/flights',oneWay:true,airlines,
    ...(to==='AUH'&&wego&&{baggage:{cabin:'7 kg',checked:'20 kg'}}),
    legs:[{from:q.origin,to,airlines,carrierCode:carrier,aircraft:['Airbus A321'],minutes:via.length?540:310,
     flightNumbers:[carrier+' 123'],stops:via.length,via,layovers:via.map(airport=>({airport,minutes:90})),
     departure:q.start+'T'+departure,arrival:q.start+'T12:30'}]}
  }
  const quotes=wego?[quote(1580,'DXB','08:50'),quote(880,'DXB','05:00',['BOM']),quote(950,'DXB','04:30',['BOM','DEL'])]:[]
  if(q.nearDestination)quotes.push(quote(wego?1400:1800,'AUH','08:50'))
  return Response.json({quotes,sources:[{id:provider,status:quotes.length?'ok':'empty'}],
   ...(q.nearDestination&&{nearby:{origins:['CCU'],destinations:['DXB','AUH'],alternatives:[]}})})
 }
 assert.equal($(near).checked,false)
 assert.equal(sky().searchParams.has('inboundaltsenabled'),false)
 await click(near)
 assert.equal(sky().searchParams.get('inboundaltsenabled'),'true')
 assert.equal(sky().searchParams.has('outboundaltsenabled'),false)
 assert.equal(sent.length,0)
 await click(button('Compare fares'))
 await waitUntil(()=>all('.ticket').length===4)
 assert.equal(calls.length,0)
 assert.deepEqual(sent.map(v=>v.provider),['wego','google'])
 assert.ok(sent.every(v=>v.nearDestination===true&&!('nearOrigin' in v)&&v.destination==='DXB'))
 assert.doesNotMatch(JSON.stringify(sent),/passport|residence|Private profile|personalContext|Planner only/)
 assert.doesNotMatch($('.flight-explorer').textContent,/Add prices|Add fares|Import prices|Clear imported fares/)
 assert.equal(all('.fx-site .flight-logo--mark').length,3)
 assert.match($('.fx-coverage').textContent,/CCU → DXB \/ AUH/)
 assert.match($('.site-min').textContent,/880/)
 const dubaiLabel=()=>$('[aria-label="Dubai (DXB)"]').closest('label').textContent
 assert.match(dubaiLabel(),/880/)
 await click(direct)
 assert.match(dubaiLabel(),/1,580/)
 assert.ok($('[aria-label="Nonstop filter"]').checked)
 assert.equal(sky().searchParams.get('preferDirects'),'true')
 assert.equal(all('.ticket').length,2)
 assert.match($('.date-heading').textContent,/2 of 4 flights/)
 assert.match($('.fx-sort button').textContent,/1,400/)
 assert.match($('.site-min').textContent,/1,400/)
 assert.match($('.ticket-point[data-nearby]').textContent,/AUH.*Abu Dhabi/)
 assert.ok($('.ticket-airline .flight-logo--mark'))
 assert.match($('.ticket-airline').textContent,/Airbus A321/)
 assert.equal($('.ticket-site [data-seller]').textContent,'Sample Agent')
 assert.match($('.ticket-site small').textContent,/via Wego/)
 assert.match($('.ticket-saving').textContent,/400 less/)
 assert.match($('.ticket').textContent,/1,800/)
 await click(button('Compare 2 prices'))
 assert.equal(all('.ticket-seller').length,2)
 assert.match($('.ticket-seller').textContent,/Cabin · 7 kg.*Checked · 20 kg/)
 assert.match(all('.ticket-seller')[1].textContent,/Check bags with seller/)
 await click('[aria-label="Abu Dhabi (AUH)"]')
 assert.equal(all('.ticket').length,1)
 await click(button('Saved'))
 await click(button('Flights'))
 assert.ok($(near).checked&&$(direct).checked&&$('[aria-label="Abu Dhabi (AUH)"]').checked)
 assert.match($('.ticket .ticket-cost strong').textContent,/1,400/)
 assert.equal(all('.ticket').length,1)
 assert.equal(sent.length,2)
 await click(near)
 assert.equal(sky().searchParams.has('inboundaltsenabled'),false)
 assert.equal(all('.ticket').length,0)
 await click(button('Compare fares'))
 await waitUntil(()=>all('.ticket').length===1)
 assert.ok(sent.slice(2).every(v=>!('nearOrigin' in v||'nearDestination' in v)))
 assert.equal(sent.length,4)
 assert.match($('.site-min').textContent,/1,580/)
 assert.doesNotMatch($('.ticket').textContent,/AUH|Abu Dhabi/)
 await click(direct)
 await click('[aria-label="1 stop filter"]')
 assert.equal(all('.ticket').length,1)
 assert.match($('.ticket-route').textContent,/1h 30m layover/)
 const maxWait=all('.fx-field').find(el=>el.textContent.startsWith('Max. layover')).querySelector('select')
 await input(maxWait,'60')
 assert.equal(all('.ticket').length,0)
 assert.equal(all('.site-min').length,0)
 assert.match($('.fx-empty').textContent,/No flights match/)
 await input(maxWait,'90')
 assert.match($('.site-min').textContent,/880/)
 await click('[aria-label="1 stop filter"]')
 await click(all('.fx-filter input').find(el=>el.getAttribute('aria-label')==='2+ stops filter'))
 assert.equal(all('.ticket').length,1)
 assert.match($('.site-min').textContent,/950/)
 assert.equal(sent.length,4)
 assert.equal(calls.length,0)
})

test('Flights checks Google for the date picked in an active no-key scan and ignores stale prices',async t=>{
 const {$,all,click,button,input,win,calls}=await flightScreen(t,{provider:false})
 await click(button('One way'))
 await input($('[aria-label="Departure flexibility"]'),'around')
 const sent=[]
 const prev=win.fetch
 win.fetch=async(url,init)=>{
  if(url!=='/api/flights/public')return prev(url,init)
  const {provider,...q}=JSON.parse(init.body)
  return new Promise(resolve=>sent.push({provider,q,signal:init.signal,finish:total=>{
   const quote={...flightQuote(q,'',total),sourceType:'public',oneWay:true,provider:'Google',
    legs:[{from:q.origin,to:q.destination,airlines:['Sample Air'],stops:0,
     departure:q.start+'T08:00',arrival:q.start+'T14:00',minutes:660}]}
   resolve(Response.json({quotes:[quote],sources:[{id:provider,status:'ok'}]}))
  }}))
 }
 await click(button('Scan 7 date options'))
 const initial=sent.find(s=>s.provider==='google'),wego=sent.find(s=>s.provider==='wego')
 assert.ok(initial&&wego)
 assert.equal(initial.q.scan,undefined)
 assert.equal(wego.q.scan,true)
 const last=all('.flight-grid td button').at(-1)
 const lastDay=last.getAttribute('aria-label').slice(0,10)
 await click(last)
 await waitUntil(()=>sent.length===3)
 assert.equal(sent.at(-1).provider,'google')
 assert.equal(sent.at(-1).q.start,lastDay)
 assert.equal(sent.at(-1).q.scan,undefined)
 assert.notEqual(initial.q.start,lastDay)
 assert.ok(initial.signal.aborted)
 await click(button('Saved'))
 assert.ok(!wego.signal.aborted)
 sent.at(-1).finish(1970)
 initial.finish(900)
 await click(button('Flights'))
 await waitUntil(()=>$('.flight-low')?.textContent.includes('1,970'))
 assert.match($('.flight-grid [aria-pressed=true]').textContent,/1,970/)
 assert.match($('.ticket-cost strong').textContent,/1,970/)
 assert.match($('.fx-site.quoted').textContent,/Google Flights.*1,970/)
 assert.doesNotMatch($('.flight-grid').textContent,/900/)
 assert.equal(sent.length,3)
 assert.equal(calls.length,0)
 await click($('.scan-progress button'))
 assert.ok(wego.signal.aborted)
})

test('Nearby progress separates a skipped airport from a priced nonstop and links each exact route',async t=>{
 const {$,win,click,all,button,airport,input}=await flightScreen(t,{provider:false})
 await airport('Arrival','DXB')
 await click(button('One way'))
 await input($('[aria-label="Flight currency"]'),'INR')
 await input($('[aria-label="Flight travellers"]'),'2')
 await click('[aria-label="Add nearby arrival airports"]')
 await click('[aria-label="Direct flights only"]')
 const {fetch}=win, calls=[]
 // Advance the simulated clock past each queue interval without live requests.
 const now=win.Date.now.bind(win.Date)
 let offset=0
 win.Date.now=()=>now()+offset
 const nearby={origins:['CCU'],destinations:['DXB','SHJ','AUH'],
  alternatives:['SHJ','AUH'].map(destination=>({origin:'CCU',destination}))}
 win.fetch=async (url,init)=>{
  if(url!=='/api/flights/public')return fetch(url,init)
  const {provider,alternative,nonstop,...q}=JSON.parse(init.body)
  calls.push([provider,alternative?.destination||q.destination,nonstop])
  offset+=7000
  const to=alternative?.destination
  const airlines=['Air Arabia Abu Dhabi']
  const quote={...flightQuote(q,'Sample Seller',1200),oneWay:true,sourceType:'public',airlines,
   legs:[{from:q.origin,to,airlines,carrierCode:'3L',minutes:330,flightNumbers:[],stops:0,
    departure:q.start+'T01:10',arrival:q.start+'T05:10'}]}
  const quotes=to==='AUH'?[quote]:[]
  return Response.json({quotes,sources:[{id:provider,status:to==='SHJ'?'error':quotes.length?'ok':'empty'}],...(!alternative&&{nearby})})
 }
 await click(button('Compare fares'))
 await waitUntil(()=>$('.ticket')&&!$('.scan-progress'))
 assert.deepEqual(calls,[['wego','DXB',undefined],['google','DXB',true],['wego','SHJ',undefined],['wego','AUH',undefined]])
 assert.match($('.ticket').textContent,/Air Arabia Abu Dhabi.*01:10.*05:10.*AUH/)
 assert.match($('.fx-pairs summary').textContent,/Wego checked 2 of 3 routes.*1 unavailable/)
 await click('.fx-pairs summary')
 const rows=all('.fx-pair')
 assert.match(rows[1].textContent,/SHJ.*Unavailable/)
 assert.match(rows[2].textContent,/AUH.*Checked.*1,200/)
 const dest=()=>new URL($('.fx-pair:last-child a').href)
 const query=()=>Buffer.from(dest().searchParams.get('tfs'),'base64url').toString('latin1')
 assert.equal(dest().searchParams.get('curr'),'INR')
 assert.equal(dest().searchParams.get('gl'),'IN')
 assert.match(query(),/\x28\x01.*CCU.*AUH.*\x40\x01\x40\x01/)
 assert.doesNotMatch(query(),/DXB|SHJ/)
 await click('[aria-label="Direct flights only"]')
 assert.doesNotMatch(query(),/\x28\x01/)
})
