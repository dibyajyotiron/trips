import test from 'node:test'
import assert from 'node:assert/strict'
import { Writable } from 'node:stream'
import { googleFlightSearchUrl } from './google-public.mjs'
import { macGooglePage } from './google-transport.mjs'

const url = googleFlightSearchUrl({origin:'JFK',destination:'LHR',start:'2030-01-20',adults:2,
  currency:'USD',market:'US',tripType:'oneway'})

function client(data, error=null, inspect=()=>{}) {
  return (file,args,options,done) => ({stdin:new Writable({
    write(chunk,encoding,cb) {
      inspect(file,args,options,String(chunk))
      cb()
      done(error,data)
    }
  })})
}

test('macOS transport sends only the validated URL to the private pipe and bounds the child', async()=>{
  const signal = new AbortController().signal
  let calls = 0
  const run = client('first\nsecond\n200\ttext/html; charset=utf-8',null,(file,args,options,input)=>{
    calls++
    assert.equal(file,'/usr/bin/curl')
    assert.equal(args[0],'-q')
    assert.ok(args.includes('=https'))
    assert.deepEqual(args.slice(-2),['--config','-'])
    assert.doesNotMatch(args.join(' '),/google|tfs|--location|cookie|--retry|--insecure|--user|--header|\s-L\b/)
    assert.equal(input,'url = "' + url + '"\n')
    assert.ok(!options.shell)
    assert.ok(Object.keys(options.env).every(k=>/^(https|no|all)_proxy$/i.test(k)))
    assert.equal(options.signal,signal)
    assert.ok(options.maxBuffer < 7_000_000 && options.timeout <= 15000)
  })
  const result = await macGooglePage(url,{signal},run)
  assert.equal(calls,1)
  assert.equal(result.status,200)
  assert.equal(result.headers.get('content-type'),'text/html; charset=utf-8')
  assert.equal(await result.text(),'first\nsecond')
})

test('external hosts, command injection, extra parameters and cancellations never launch a process', async()=>{
  let calls=0
  const run = ()=>{calls++; throw Error()}
  for(const candidate of [url.replace('https:','http:'),url.replace('google.com','google.com.invalid'),
    url.replace('flights?','flights/search?'),url+'&user=secret',url+'\n',url+'"\nlocation',
    url.replace('tfs=','tfs={a,b}'),url.replace('US&hl','US%20&hl'),null])
    await assert.rejects(macGooglePage(candidate,{},run),/Invalid Google Flights search/)
  await assert.rejects(macGooglePage(url,{signal:AbortSignal.abort()},run),{name:'AbortError'})
  assert.equal(calls,0)
})

test('discard redirects, refusals and malformed responses without disclosing page or process errors', async()=>{
  for(const code of [302,403,429,500]){
    const result=await macGooglePage(url,{},client('sensitive body\n'+code+'\tapplication/binary'))
    assert.equal(result.status,code)
    assert.equal(await result.text(),'')
  }
  await assert.rejects(macGooglePage(url,{},client('no trailer')),/Invalid Google Flights response/)
  await assert.rejects(macGooglePage(url,{},client('',Error('sensitive'))),error=>
    error.message === 'No Google Flights page.')
})

test('the public city guide path accepts only a short slug with no parameters',async()=>{
  const prefix='https://www.google.com/travel/flights/flights-to-'
  const guide=prefix+'new-york.html'
  let calls=0
  const run=client('guide\n200\ttext/html',null,(_file,_args,_opts,input)=>{
    calls++
    assert.equal(input,'url = "'+guide+'"\n')
  })
  assert.equal(await (await macGooglePage(guide,{},run)).text(),'guide')
  for(const path of ['','n/../a.html','a.html?secret','a.html#b','a%2f.html','a.html\n','a'.repeat(100)+'.html']){
    await assert.rejects(macGooglePage(prefix+path,{},run),/Invalid Google Flights search/)
  }
  assert.equal(calls,1)
})

test('the largest supported return nonstop search fits the bounded transport',async()=>{
  const full = googleFlightSearchUrl({origin:'JFK',destination:'LHR',nearOrigin:true,nearDestination:true,
    start:'2030-01-20',end:'2030-01-27',adults:9,currency:'USD',market:'US',tripType:'return'},
    {origins:['JFK','EWR','LGA','SWF','ISP'],destinations:['LHR','LGW','LTN','STN','LCY'],nonstop:true})
  assert.equal(new URL(full).searchParams.get('tfs').length,260)
  assert.equal((await macGooglePage(full,{},client('ok\n200\ttext/html'))).status,200)
  await assert.rejects(macGooglePage(full.replace('tfs=','tfs=x'),{},()=>assert.fail()),/Invalid Google Flights search/)
})
