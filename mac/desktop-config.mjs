// The native app writes a single size-limited JSON line to a private pipe.
// Leave the pipe open to let the server observe EOF if the app disappears.
const allowed = new Set([
  'SERPAPI_KEY', 'SKYSCANNER_API_KEY', 'SKYSCANNER_HOTEL_IDS', 'WEGO_ACCESS_TOKEN',
  'AGODA_API_KEY', 'AGODA_API_URL', 'AGODA_CITY_IDS', 'AGODA_SITE_ID'
])
try {
  if (process.env.TRIPS_DESKTOP !== '1') throw Error()
  const data = await new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    const read = chunk => {
      if ((bytes += chunk.length) > 4096) return reject()
      chunks.push(chunk)
      const end = chunk.indexOf(10)
      if (end !== -1) {
        if (end !== chunk.length - 1) return reject()
        process.stdin.pause()
        // A failed bind must be free to exit even while the parent is alive.
        // Once listening, the HTTP server keeps the event loop running.
        process.stdin.unref?.()
        process.stdin.off('data', read)
        process.stdin.off('end', reject)
        const line = Buffer.concat(chunks)
        for (const part of chunks) part.fill(0)
        resolve(line)
      }
    }
    process.stdin.once('end', reject)
    process.stdin.on('data', read)
  })
  let settings
  try { settings = JSON.parse(data.toString('utf8')) }
  finally { data.fill(0) }

  // The packaged launcher lives beside explorer/. In a source checkout it's in mac/.
  const base = new URL(import.meta.url.endsWith('/mac/desktop-config.mjs') ? '../explorer/' : './explorer/', import.meta.url)
  const { configureDesktopToken } = await import(new URL('desktop-token.mjs', base))
  const { configureRegistrationKey } = await import(new URL('registration-store.mjs', base))
  if (typeof settings.TRIPS_REGISTRATION_KEY !== 'string') throw Error()
  const key = Buffer.from(settings.TRIPS_REGISTRATION_KEY, 'base64')
  try {
    if (key.length !== 32 || key.toString('base64') !== settings.TRIPS_REGISTRATION_KEY) throw Error()
    configureDesktopToken(settings.TRIPS_DESKTOP_TOKEN)
    configureRegistrationKey(key)
  } finally {
    key.fill(0)
    delete settings.TRIPS_REGISTRATION_KEY
    delete settings.TRIPS_DESKTOP_TOKEN
  }
  for (const [key, value] of Object.entries(settings)) {
    if (allowed.has(key) && typeof value === 'string' && !/[\0\r\n]/.test(value)) process.env[key] = value
  }
} catch {
  // Never echo a parser error because it could include part of a credential.
  console.error('Trips could not open the private desktop settings.')
  process.exit(1)
}
