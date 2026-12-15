// Start the actual packaged child with a temporary, synthetic profile.
// Never use the current user's settings, state or subscription.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'

const root = resolve(process.argv[2], 'Contents')
const state = mkdtempSync(join(tmpdir(), 'trips-smoke-'))
const cookie = randomBytes(32).toString('hex')
const child = spawn(join(root,'Helpers/node'), ['--experimental-strip-types', '--import', './desktop-config.mjs', 'explorer/server.mjs'], {
  cwd: join(root,'Resources/server'), timeout: 20000,
  env: {PATH:'/usr/bin:/bin', HOME:state, TRIPS_DATA_DIR:state, TRIPS_DESKTOP:'1', PORT:'0', NODE_ENV:'production'}
})
const stopped = once(child, 'exit')
try {
  child.stdin.write(JSON.stringify({TRIPS_REGISTRATION_KEY: randomBytes(32).toString('base64'), TRIPS_DESKTOP_TOKEN:cookie})+'\n')
  let origin
  for await (const line of createInterface({input: child.stdout})) {
    const match = /^Trips Explorer is running at (http:\/\/127\.0\.0\.1:\d+)\/$/.exec(line)
    if (match) { origin=match[1]; break }
  }
  assert.ok(origin, 'Packaged service did not start')
  const get = (path, authorized=true) => fetch(origin+path, {headers: authorized ? {cookie:'trips_desktop='+cookie} : {}})
  assert.equal((await get('/', false)).status,403)
  assert.equal((await get('/auth/status', false)).status,403)
  assert.equal((await get('/private-migration',false)).status,200)
  assert.equal((await get('/')).status,200)
  assert.equal((await get('/explore/trips.js')).status,200)
  const status = await (await get('/auth/status')).json()
  assert.equal(status.desktop,true)
  assert.equal(status.signedIn,false)
  assert.deepEqual(readdirSync(state), ['registrations.enc'])
  console.log('Packaged service passed session, private profile, globe and authorization checks.')
} finally {
  child.stdin.end()
  const [code] = await stopped
  rmSync(state,{recursive:true,force:true})
  assert.equal(code,0)
}
