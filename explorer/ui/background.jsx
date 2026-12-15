import {useEffect,useReducer,useRef} from 'react'
import {mapJobs} from './map-jobs.mjs'

export function useChecks({merge,onAuth,scope=0}){
 const handlers=useRef({})
 handlers.current={merge,onAuth}
 const [,changed]=useReducer(n=>n+1,0)
 const store=useRef(null)
 if(!store.current)store.current=mapJobs({
  changed,merge:(...args)=>handlers.current.merge(...args),onAuth:()=>handlers.current.onAuth()
 })
 const jobs=store.current
 useEffect(()=>()=>jobs.dispose(),[jobs])
 return {
  queue:(d,q,options)=>jobs.submit(d,q,{...options,scope:options.scope??scope}),
  prices:(d,q,enabled,refresh=false,group=scope)=>jobs.submit(d,q,{enabled,scope:group,partner:true,immediate:refresh}),
  stop:key=>key===undefined?jobs.stopScope():jobs.stopScope(scope,key),
  stopScope:jobs.stopScope,
  clearPending:()=>jobs.clearPending(scope),
  working:jobs.working(scope),
  activity:jobs.activity,
  forTrip:(d,q)=>jobs.status(scope,d,q)
 }
}
