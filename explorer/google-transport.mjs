// Google serves its public landing page to macOS's standard HTTP client.
// Keep it server-only. One request per check, with no browser session, user
// configuration, redirects, retries, external shell or request URL in argv.
import { execFile } from 'node:child_process'

const allowed = /^https:\/\/www\.google\.com\/travel\/flights\?tfs=[A-Za-z0-9_-]{1,256}&gl=[A-Z]{2}&hl=en&curr=[A-Z]{3}$/
const allowedGuide = /^https:\/\/www\.google\.com\/travel\/flights\/flights-to-[a-z0-9][a-z0-9-]{0,90}\.html$/
const networkSettings = ['https_proxy','HTTPS_PROXY','no_proxy','NO_PROXY','all_proxy','ALL_PROXY']
const limit = 6_000_000

export async function macGooglePage(url, {signal} = {}, run = execFile) {
  if (typeof url !== 'string' || (!allowed.test(url) && !allowedGuide.test(url))) throw new Error('Invalid Google Flights search.')
  signal?.throwIfAborted()
  const env = Object.fromEntries(networkSettings.filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const args = ['-q','--silent','--proto','=https','--globoff','--max-time','14',
    '--max-filesize',String(limit),'--write-out','\n%{http_code}\t%{content_type}','--config','-']
  const options = {env, signal, timeout:15000, maxBuffer:limit+500, encoding:'utf8'}
  const output = await new Promise((resolve,reject) => {
    const failed = () => reject(new Error('No Google Flights page.'))
    const child = run('/usr/bin/curl',args,options,(error,data)=>error ? failed() : resolve(data))
    child.stdin.on('error',failed)
    child.stdin.end('url = "' + url + '"\n')
  })
  signal?.throwIfAborted()
  const end = output.lastIndexOf('\n')
  const match = end >= 0 && /^([2-5]\d\d)\t([^\r\n]{0,250})$/.exec(output.slice(end+1))
  if (!match) throw new Error('Invalid Google Flights response.')
  const status = Number(match[1])
  if (status !== 200) return new Response(null,{status})
  return new Response(output.slice(0,end),{headers:{'content-type':match[2]}})
}

export const googlePageRequest = process.platform === 'darwin' ? macGooglePage : fetch
