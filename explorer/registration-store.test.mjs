import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, linkSync, mkdtempSync, readFileSync, readdirSync, rmSync,
  statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const failed = { message: 'Registration storage unavailable' }
const restart = () => import('./registration-store.mjs?' + randomUUID())
const fixture = () => {
  const id = randomUUID()
  return { host: 'urn:uuid:' + randomUUID(), last: id, accounts: [{
    id, client: 'test_client', label: 'Account 1', subject: randomBytes(32).toString('base64url'), welcomed: true
  }] }
}

function sandbox(t) {
  const directory = mkdtempSync(join(tmpdir(), 'trips-registration-test-'))
  const previous = process.env.TRIPS_DATA_DIR
  process.env.TRIPS_DATA_DIR = relative(process.cwd(), directory)
  t.after(() => {
    if (previous === undefined) delete process.env.TRIPS_DATA_DIR
    else process.env.TRIPS_DATA_DIR = previous
    rmSync(directory, { recursive: true, force: true })
  })
  return { directory, file: join(directory, 'registrations.enc'), legacy: join(directory, 'registrations.json'),
    key: randomBytes(32), data: fixture() }
}

test('desktop needs a dedicated key, standalone keeps state in memory and ignores disk', async t => {
  const { directory, key, legacy, data } = sandbox(t)
  const { configureRegistrationKey, registrationStore } = await restart()
  assert.throws(() => registrationStore(true).load(), failed)
  for (const invalid of [undefined, key.toString('base64'), key.subarray(0, 31), randomBytes(33)]) {
    assert.throws(() => configureRegistrationKey(invalid), failed)
  }
  assert.deepEqual(readdirSync(directory), [])
  writeFileSync(legacy, JSON.stringify(data), { mode: 0o600 })
  const store = registrationStore(false)
  const original = store.load()
  assert.notEqual(original.host, data.host)
  store.save(original)
  assert.notEqual(registrationStore(false).load().host, original.host)
  assert.deepEqual(readdirSync(directory), ['registrations.json'])
  assert.deepEqual(JSON.parse(readFileSync(legacy)), data)
})

test('migrates legacy registrations, uses new nonces, survives buffer erasure and restart', async t => {
  const { directory, file, legacy, key, data } = sandbox(t)
  writeFileSync(legacy, JSON.stringify(data), { mode: 0o600 })
  const first = await restart()
  const incoming = Buffer.from(key)
  first.configureRegistrationKey(incoming)
  incoming.fill(0)
  assert.throws(() => first.configureRegistrationKey(key), failed)
  const store = first.registrationStore(true)
  assert.deepEqual(store.load(), data)
  assert.deepEqual(readdirSync(directory), ['registrations.enc'])
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const ciphertext = readFileSync(file)
  for (const secret of [key, data.host, ...Object.values(data.accounts[0]).filter(v => typeof v === 'string')]) {
    assert.equal(ciphertext.includes(secret), false)
  }
  store.save(data)
  assert.notDeepEqual(readFileSync(file), ciphertext)
  const next = await restart()
  next.configureRegistrationKey(key)
  assert.deepEqual(next.registrationStore(true).load(), data)
})

test('wrong keys, changes to header, nonce, ciphertext, tag or truncation cannot trigger a reset or downgrade', async t => {
  const { key, file, legacy } = sandbox(t)
  const first = await restart()
  first.configureRegistrationKey(key)
  const store = first.registrationStore(true)
  const data = store.load()
  const bytes = readFileSync(file)
  writeFileSync(legacy, JSON.stringify(data), { mode: 0o600 })
  const wrong = await restart()
  assert.throws(() => wrong.configureRegistrationKey(randomBytes(32)), failed)
  assert.deepEqual(readFileSync(file), bytes)
  for (const offset of [0, 25, 42, bytes.length - 1, -1]) {
    const corrupt = offset < 0 ? bytes.subarray(0, 12) : Buffer.from(bytes)
    if (offset >= 0) corrupt[offset] ^= 1
    writeFileSync(file, corrupt)
    const next = await restart()
    assert.throws(() => next.configureRegistrationKey(key), failed)
    assert.throws(() => next.registrationStore(true).load(), failed)
    assert.throws(() => store.load(), failed)
    assert.throws(() => store.save(data), failed)
    assert.deepEqual(readFileSync(file), corrupt)
    assert.deepEqual(JSON.parse(readFileSync(legacy)), data)
  }
})

test('interrupted migration removes only identical legacy state and refuses conflicts', async t => {
  const { file, legacy, key, data } = sandbox(t)
  const first = await restart()
  first.configureRegistrationKey(key)
  const before = readFileSync(file)
  writeFileSync(legacy, JSON.stringify(data), { mode: 0o600 })
  const next = await restart()
  assert.throws(() => next.configureRegistrationKey(key), failed)
  assert.deepEqual(JSON.parse(readFileSync(legacy)), data)
  assert.deepEqual(readFileSync(file), before)
  writeFileSync(legacy, JSON.stringify(first.registrationStore(true).load()))
  next.configureRegistrationKey(key)
  assert.equal(existsSync(legacy), false)
  assert.deepEqual(readFileSync(file), before)
})

test('invalid data, insecure permissions, links and a blocked destination leave the original intact', async t => {
  const { directory, file, legacy, key, data } = sandbox(t)
  const { configureRegistrationKey } = await restart()
  const refuse = () => assert.throws(() => configureRegistrationKey(key), failed)
  writeFileSync(legacy, 'invalid sensitive fixture', { mode: 0o600 })
  refuse()
  assert.equal(readFileSync(legacy, 'utf8'), 'invalid sensitive fixture')
  writeFileSync(legacy, JSON.stringify(data))
  chmodSync(directory, 0o755)
  refuse()
  chmodSync(directory, 0o700)
  chmodSync(legacy, 0o644)
  refuse()
  chmodSync(legacy, 0o600)
  const copy = join(directory, 'copy')
  linkSync(legacy, copy)
  refuse()
  unlinkSync(copy)
  assert.equal(existsSync(file), false)
  symlinkSync(legacy, file)
  refuse()
  assert.deepEqual(JSON.parse(readFileSync(legacy)), data)
})

test('failed encrypted writes cannot consume or replace valid legacy state', async t => {
  const { legacy, file, data, key } = sandbox(t)
  // A valid mapping that only exceeds the size ceiling after GCM framing.
  data.accounts[0].client += 'x'.repeat(1024 * 1024 - JSON.stringify(data).length)
  const original = JSON.stringify(data)
  writeFileSync(legacy, original, { mode: 0o600 })
  const { configureRegistrationKey } = await restart()
  assert.throws(() => configureRegistrationKey(key), failed)
  assert.equal(existsSync(file), false)
  assert.equal(readFileSync(legacy, 'utf8') === original, true)
})
