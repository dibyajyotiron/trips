// Exercise the bundled preload and stdin handoff without opening a socket,
// launching an app or reading user settings. All credentials are synthetic.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packaged = resolve('desktop-config.mjs')
const preload = existsSync(packaged) ? packaged : fileURLToPath(new URL('../desktop-config.mjs', import.meta.url))
const args = ['--import', preload, '-e']
const directory = mkdtempSync(join(tmpdir(), 'trips-pipe-test-'))
const settings = {
  TRIPS_REGISTRATION_KEY: randomBytes(32).toString('base64'),
  TRIPS_DESKTOP_TOKEN: randomBytes(32).toString('hex')
}
async function check({ script = '', input, expected, expectReady = false }) {
  const child = spawn(process.execPath, [...args, script], {
    env: { PATH: '/usr/bin:/bin', TRIPS_DESKTOP: '1', TRIPS_DATA_DIR: directory }, timeout: 4000
  })
  const finished = once(child, 'exit')
  let output = ''
  child.stdout.on('data', chunk => {
    output += chunk.toString()
    if (expectReady && output.includes('ready')) child.stdin.end()
  })
  child.stderr.on('data', chunk => { output += chunk.toString() })
  child.stdin.write(input + '\n')
  const [status] = await finished
  assert.equal(status, expected)
  for (const secret of ['fixture', ...Object.values(settings)]) assert(!output.includes(secret))
  if (expectReady) assert.match(output, /ready/)
}

try {
  for (const input of ['{"secret":"fixture"', '{}',
    JSON.stringify({ ...settings, TRIPS_DESKTOP_TOKEN: undefined }),
    JSON.stringify({ ...settings, TRIPS_DESKTOP_TOKEN: 'F'.repeat(64) }),
    JSON.stringify({ ...settings, TRIPS_REGISTRATION_KEY: undefined }),
    JSON.stringify({ ...settings, TRIPS_REGISTRATION_KEY: settings.TRIPS_REGISTRATION_KEY + '!' }),
    JSON.stringify({ ...settings, TRIPS_REGISTRATION_KEY: randomBytes(31).toString('base64') }),
    JSON.stringify(settings).padEnd(4096)]) {
    await check({ input, expected: 1 })
  }
  assert.deepEqual(readdirSync(directory), [])
  await check({
    input: JSON.stringify({ ...settings, SERPAPI_KEY: 'fixture', NODE_OPTIONS: 'ignored', OPENAI_API_KEY: 'ignored' }).padEnd(4095),
    script: "if (process.env.SERPAPI_KEY === 'fixture' && !process.env.NODE_OPTIONS && !process.env.OPENAI_API_KEY && !process.env.TRIPS_REGISTRATION_KEY && !process.env.TRIPS_DESKTOP_TOKEN) process.exitCode = 17",
    expected: 17 // A failed bind may exit even with the pipe still open.
  })
  assert.deepEqual(readdirSync(directory), ['registrations.enc'])
  await check({ input: JSON.stringify({ ...settings, TRIPS_REGISTRATION_KEY: randomBytes(32).toString('base64') }), expected: 1 })
  await check({
    input: JSON.stringify({ ...settings, TRIPS_DESKTOP_TOKEN: randomBytes(32).toString('hex') }), expectReady: true,
    script: "setInterval(() => {}, 5000); process.stdin.on('end', () => process.exit(0)); process.stdin.resume(); console.log('ready')",
    expected: 0 // Clean shutdown on EOF when the parent exits.
  })
} finally {
  rmSync(directory, { recursive: true, force: true })
}
console.log('Passed private pipe, encrypted registration, partner allowlist and shutdown checks.')
