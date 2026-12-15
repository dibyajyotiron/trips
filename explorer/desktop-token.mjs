// The native launcher shares a fresh per-process capability with WebKit and
// this server. Keep its bytes out of URLs, command-line arguments and env.
import { timingSafeEqual } from 'node:crypto'

const format = /^[a-f0-9]{64}$/
let expected

export function configureDesktopToken(token) {
  if (expected || typeof token !== 'string' || !format.test(token)) throw Error('Invalid desktop configuration')
  expected = Buffer.from(token, 'hex')
}

export function authorizedDesktopCookie(header) {
  if (!expected || typeof header !== 'string') return false
  const name = 'trips_desktop='
  const matches = header.split(';').map(item => item.trim()).filter(item => item.startsWith(name))
  if (matches.length !== 1) return false
  const value = matches[0].slice(name.length)
  return format.test(value) && timingSafeEqual(expected, Buffer.from(value, 'hex'))
}
