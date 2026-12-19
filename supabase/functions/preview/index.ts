// Nuronchat link preview: a Supabase Edge Function (verify_jwt on, so only signed-in people can use it).
//   POST { url } -> { url, title, desc, image, site } read from the page's Open Graph / <title> tags.
// Only public http(s) pages: local and private addresses are refused, at most 3 redirects, 5 s, 400 KB.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const privateV4 = (ip: string) => {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255))) return true
  const [a, b] = p
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127) || a >= 224
}
const privateV6 = (ip: string) => {
  const x = ip.toLowerCase().replace(/^\[|\]$/g, '')
  if (x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80')) return true
  const m = x.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  return m ? privateV4(m[1]) : false
}

/** A public web address, checked by name and by the addresses it points to. */
const safe = async (u: URL) => {
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  if (u.username || u.password || (u.port && !['80', '443'].includes(u.port))) return false
  const h = u.hostname.replace(/^\[|\]$/g, '')
  if (!h.includes('.') && !h.includes(':')) return false
  if (/^localhost$|\.local$|\.internal$/i.test(h)) return false
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return !privateV4(h)
  if (h.includes(':')) return !privateV6(h)
  try {
    const [a, aaaa] = await Promise.all([Deno.resolveDns(h, 'A').catch(() => []), Deno.resolveDns(h, 'AAAA').catch(() => [])])
    if (!a.length && !aaaa.length) return false
    return !a.some(privateV4) && !aaaa.some(privateV6)
  } catch { return false }
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, ' ').trim()

const meta = (html: string, names: string[]) => {
  for (const n of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*>`, 'i')
    const tag = html.match(re)?.[0]
    const v = tag?.match(/content=["']([^"']*)["']/i)?.[1]
    if (v) return decode(v)
  }
  return ''
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { url } = await req.json().catch(() => ({}))
    if (typeof url !== 'string' || url.length > 2000) return json({ error: 'bad url' }, 400)
    let u = new URL(url)
    let res: Response | null = null
    for (let i = 0; i < 4; i++) {
      if (!(await safe(u))) return json({ error: 'blocked' }, 400)
      res = await fetch(u, {
        redirect: 'manual', signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NuronchatPreview/1.0)', Accept: 'text/html', 'Accept-Language': 'en' },
      })
      const loc = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && loc) { await res.body?.cancel(); u = new URL(loc, u); res = null; continue }
      break
    }
    if (!res || !res.ok || !(res.headers.get('content-type') || '').includes('text/html')) { await res?.body?.cancel(); return json({ error: 'no page' }, 404) }
    // Read the head of the page only.
    const reader = res.body!.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (size < 400_000) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value); size += value.length
      if (new TextDecoder().decode(value).includes('</head>')) break
    }
    await reader.cancel().catch(() => {})
    const html = new TextDecoder().decode(new Uint8Array(chunks.flatMap((c) => [...c])))
    const title = meta(html, ['og:title', 'twitter:title']) || decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '')
    if (!title) return json({ error: 'no title' }, 404)
    const desc = meta(html, ['og:description', 'twitter:description', 'description'])
    let image = meta(html, ['og:image', 'og:image:url', 'twitter:image'])
    try { image = image ? new URL(image, u).href : '' } catch { image = '' }
    if (!image.startsWith('https://')) image = ''
    const site = meta(html, ['og:site_name']) || u.hostname.replace(/^www\./, '')
    return json({ url: u.href, title: title.slice(0, 200), desc: desc.slice(0, 300), image: image.slice(0, 1000), site: site.slice(0, 80) })
  } catch (e) {
    console.error(e)
    return json({ error: 'failed' }, 500)
  }
})
