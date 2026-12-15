// The WebView is ephemeral. Only the native vault can persist Trips data.
// Browser storage is inspected by key name solely to offer removal of old copies.
const profileKey=/^trips\.v3\.(auto|prefs|saved|suggestions)\.(?:local|[a-fA-F\d]{8}-(?:[a-fA-F\d]{4}-){3}[a-fA-F\d]{12})$/
const legacyKey=/^trips\.v3\.(?:intent|(?:auto|prefs|saved|suggestions|draft)\.[a-zA-Z0-9_-]+)$/

function checkRecord(key,value){
 const match=profileKey.exec(key)
 if(!match||typeof value!=='string')throw Error('Invalid vault record')
 const data=JSON.parse(value)
 const valid=match[1]==='auto'?typeof data==='boolean':match[1]==='prefs'?data&&typeof data==='object'&&!Array.isArray(data):Array.isArray(data)
 if(!valid)throw Error('Invalid vault value')
}

function browserLegacy(win,remove=false){
 let found=false,blocked=false
 for(const area of ['localStorage','sessionStorage']){
  try{
   const storage=win[area]
   for(let i=storage.length-1;i>=0;i--){
    const key=storage.key(i)
    if(!legacyKey.test(key))continue
    if(remove)storage.removeItem(key)
    else found=true
   }
  }catch{blocked=true}
 }
 if(remove&&!blocked)return browserLegacy(win)
 return blocked?'blocked':found?'present':'none'
}

async function send(bridge,message){
 let timer
 try{
  return await Promise.race([
   bridge.postMessage(message),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Vault timed out')),30000)})
  ])
 }finally{clearTimeout(timer)}
}

export function createStorage(){
 const records=new Map(),listeners=new Set()
 let status={mode:'memory',legacy:'none'},bridge,web,queue=Promise.resolve()
 function update(mode,legacy='none'){
  status={mode,legacy}
  for(const listener of listeners)listener()
 }
 function fail(){
  bridge=null
  update('failed')
 }
 return {
  // Drafts only need to survive switches between accounts in the same window.
  drafts:new Map(),
  subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener)},
  snapshot(){return status},
  async initialize(win){
   try{
    const handler=win.webkit?.messageHandlers?.tripsVault
    if(!handler){
     if(win.navigator?.userAgent?.includes('TripsDesktop/'))return fail()
     web=win
     update('memory',browserLegacy(win))
     return
    }
    const data=await send(handler,{action:'load'})
    if(!data||typeof data!=='object'||Array.isArray(data))return fail()
    const entries=Object.entries(data)
    for(const [key,value] of entries)checkRecord(key,value)
    for(const [key,value] of entries)records.set(key,value)
    bridge=handler
    update('encrypted')
   }catch{fail()}
  },
  removeLegacy(){
   if(web)update('memory',browserLegacy(web,true))
  },
  getItem(key){return records.get(key)??null},
  setItem(key,value){
   checkRecord(key,value)
   records.set(key,value)
   if(!bridge)return
   // Serialize writes. An unavailable vault must never lead to a disk fallback
   // or an empty session overwriting a profile we could not unlock.
   queue=queue.then(async()=>{
    if(bridge&&await send(bridge,{action:'set',key,value})!==true)fail()
   }).catch(fail)
  }
 }
}

export const storage=createStorage()
export const localRetention=()=>storage.snapshot().mode==='encrypted'?'Encrypted on this Mac':'Until reload or close'
