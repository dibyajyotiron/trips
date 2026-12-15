// One local server owns the account mapping. OAuth credentials remain in siwc's session map.
import { createCipheriv, createDecipheriv, createSecretKey, randomBytes, randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const header = Buffer.from('Trips registrations v1\0')
const nonceSize = 12, tagSize = 16, maxSize = 1024 * 1024
const fresh = () => ({ host: 'urn:uuid:' + randomUUID(), accounts: [] })
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/
const check = ok => { if (!ok) throw Error('Registration storage unavailable') }
let desktopStore

// Do not pass parser excerpts, filesystem paths or crypto errors to callers or logs.
function guarded(operation) {
  try { return operation() }
  catch { throw Error('Registration storage unavailable') }
}

function validated(data) {
  check(data.host.startsWith('urn:uuid:') && uuid.test(data.host.slice(9)) && Array.isArray(data.accounts))
  check(Object.keys(data).every(name => ['host', 'accounts', 'last'].includes(name)))
  for (const account of data.accounts) {
    check(Object.keys(account).length === 5 &&
      typeof account.id === 'string' && uuid.test(account.id) &&
      typeof account.label === 'string' && /^Account [1-9]\d*$/.test(account.label) &&
      typeof account.client === 'string' && account.client.length &&
      typeof account.subject === 'string' && /^[\w-]{43}$/.test(account.subject) &&
      typeof account.welcomed === 'boolean')
  }
  check(data.last === undefined || data.accounts.some(a => a.id === data.last))
  return data
}

function encryptedStore(directory, key) {
  const file = join(directory, 'registrations.enc')
  const legacy = join(directory, 'registrations.json')
  const owned = stats => stats.uid === process.getuid() && !(stats.mode & 0o077)
  function checkDirectory() {
    const stats = lstatSync(directory)
    check(stats.isDirectory() && owned(stats))
  }
  function read(path) {
    checkDirectory()
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stats = fstatSync(fd)
      check(stats.isFile() && owned(stats) && stats.nlink === 1 && stats.size <= maxSize)
      return readFileSync(fd)
    } finally { closeSync(fd) }
  }
  function decrypt(path) {
    const bytes = read(path)
    const start = header.length + nonceSize
    check(bytes.length > start + tagSize && bytes.subarray(0, header.length).equals(header))
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(header.length, start), { authTagLength: tagSize })
    cipher.setAAD(header)
    cipher.setAuthTag(bytes.subarray(-tagSize))
    const plaintext = Buffer.concat([cipher.update(bytes.subarray(start, -tagSize)), cipher.final()])
    try { return validated(JSON.parse(plaintext.toString())) }
    finally { plaintext.fill(0) }
  }
  function write(data) {
    checkDirectory()
    const nonce = randomBytes(nonceSize)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(header)
    const bytes = Buffer.concat([header, nonce, cipher.update(JSON.stringify(validated(data))), cipher.final(), cipher.getAuthTag()])
    check(bytes.length <= maxSize)
    const temp = file + '.' + randomUUID()
    const fd = openSync(temp, 'wx', 0o600)
    try {
      try { writeFileSync(fd, bytes); fsyncSync(fd) }
      finally { closeSync(fd) }
      check(isDeepStrictEqual(decrypt(temp), data))
      renameSync(temp, file)
    } catch (error) {
      unlinkSync(temp)
      throw error
    }
    const dir = openSync(directory, constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_RDONLY)
    try { fsyncSync(dir) }
    finally { closeSync(dir) }
  }

  mkdirSync(directory, { recursive: true, mode: 0o700 })
  checkDirectory()
  // Never fall back to plaintext if ciphertext exists but cannot be authenticated.
  const current = lstatSync(file, { throwIfNoEntry: false }) && decrypt(file)
  if (lstatSync(legacy, { throwIfNoEntry: false })) {
    const source = read(legacy)
    let previous
    try { previous = validated(JSON.parse(source.toString())) }
    finally { source.fill(0) }
    if (!current) write(previous)
    // Also recovers an interruption between committing the encrypted file and cleanup.
    check(isDeepStrictEqual(decrypt(file), previous))
    unlinkSync(legacy)
  } else if (!current) write(fresh())

  return {
    load: () => guarded(() => decrypt(file)),
    save: data => guarded(() => { check(decrypt(file).host === data.host); write(data) })
  }
}

// The desktop launcher passes a dedicated key once over its private stdin pipe.
// createSecretKey copies the bytes, so the caller can wipe its buffer immediately.
export function configureRegistrationKey(bytes) {
  check(!desktopStore && Buffer.isBuffer(bytes) && bytes.length === 32 && process.env.TRIPS_DATA_DIR)
  desktopStore = guarded(() => encryptedStore(resolve(process.env.TRIPS_DATA_DIR), createSecretKey(bytes)))
}

export function registrationStore(desktop) {
  if (desktop) return {
    load() { check(desktopStore); return desktopStore.load() },
    save(data) { check(desktopStore); desktopStore.save(data) }
  }
  let memory = fresh()
  return {
    load: () => structuredClone(memory),
    save(data) { memory = structuredClone(validated(data)) }
  }
}
