// Nuronchat push: a Supabase Edge Function (Deno) that sends Web Push for new messages.
// Verify JWT is OFF: the database trigger (migration 0003) calls it with the x-hook secret from app_keys.
// No secrets to set: the VAPID key pair is made on first use and kept in app_keys.
//
//   GET ?action=key                -> { key }   public VAPID key for PushManager.subscribe
//   POST { action: 'send', id }    (trigger)    notify the other members of the message's chat
//   POST { action: 'call', id }    (trigger)    ring the person being called
//   POST { action: 'gcall', id }   (trigger)    ring the other members of a group call
//   POST { action: 'sweep' }       (pg_cron)    delete expired (disappearing) messages and statuses and their files,
//                                               and view-once photos older than 14 days

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const SUBJECT = 'https://chat.nuronix.tech/'
const WORDS: Record<string, { photo: string; file: string; voice: string; video: string; call: string; vcall: string; missed: string; gcall: string; gvcall: string; location: string }> = {
  en: { photo: '📷 Photo', file: '📎 File', voice: '🎤 Voice message', video: '🎬 Video', call: '📞 Incoming call', vcall: '🎥 Incoming video call', missed: '📞 Missed call', gcall: '📞 Group call', gvcall: '🎥 Group video call', location: '📍 Location' },
  ru: { photo: '📷 Фото', file: '📎 Файл', voice: '🎤 Голосовое сообщение', video: '🎬 Видео', call: '📞 Входящий звонок', vcall: '🎥 Входящий видеозвонок', missed: '📞 Пропущенный звонок', gcall: '📞 Групповой звонок', gvcall: '🎥 Групповой видеозвонок', location: '📍 Местоположение' },
  tg: { photo: '📷 Акс', file: '📎 Файл', voice: '🎤 Паёми овозӣ', video: '🎬 Видео', call: '📞 Занги воридотӣ', vcall: '🎥 Видеозанги воридотӣ', missed: '📞 Занги қабулнашуда', gcall: '📞 Занги гурӯҳӣ', gvcall: '🎥 Видеозанги гурӯҳӣ', location: '📍 Ҷойгиршавӣ' },
  fa: { photo: '📷 عکس', file: '📎 فایل', voice: '🎤 پیام صوتی', video: '🎬 ویدیو', call: '📞 تماس ورودی', vcall: '🎥 تماس تصویری ورودی', missed: '📞 تماس بی‌پاسخ', gcall: '📞 تماس گروهی', gvcall: '🎥 تماس تصویری گروهی', location: '📍 موقعیت مکانی' },
  ar: { photo: '📷 صورة', file: '📎 ملف', voice: '🎤 رسالة صوتية', video: '🎬 فيديو', call: '📞 مكالمة واردة', vcall: '🎥 مكالمة فيديو واردة', missed: '📞 مكالمة فائتة', gcall: '📞 مكالمة جماعية', gvcall: '🎥 مكالمة فيديو جماعية', location: '📍 الموقع' },
  tr: { photo: '📷 Fotoğraf', file: '📎 Dosya', voice: '🎤 Sesli mesaj', video: '🎬 Video', call: '📞 Gelen arama', vcall: '🎥 Gelen görüntülü arama', missed: '📞 Cevapsız arama', gcall: '📞 Grup araması', gvcall: '🎥 Görüntülü grup araması', location: '📍 Konum' },
}

// ---------- Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID), WebCrypto only ----------

const enc = new TextEncoder()
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
const cat = (...a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of a) out.set(x, i), (i += x.length)
  return out
}
const hmac = async (key: Uint8Array, data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data))

type Keys = { pub: string; priv: JsonWebKey }
type Sub = { endpoint: string; keys: { p256dh: string; auth: string } }

const makeKeys = async (): Promise<Keys> => {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  return { pub: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), priv: await crypto.subtle.exportKey('jwk', k.privateKey) }
}

const vapid = async (endpoint: string, keys: Keys) => {
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })))
  const key = await crypto.subtle.importKey('jwk', keys.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)))
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`
}

const encrypt = async (sub: Sub, payload: Uint8Array) => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const uaPub = unb64u(sub.keys.p256dh)
  const auth = unb64u(sub.keys.auth)
  const as = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey))
  const ua = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: ua }, as.privateKey, 256))
  const ikm = await hmac(await hmac(auth, shared), cat(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(payload, new Uint8Array([2]))))
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPub.length]), asPub, ct)
}

const push = async (sub: Sub, data: unknown, keys: Keys, ttl = 24 * 3600) =>
  fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapid(sub.endpoint, keys),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: 'high',
    },
    body: await encrypt(sub, enc.encode(JSON.stringify(data))),
  })

// ---------- The function ----------

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    return await handle(req)
  } catch (e) {
    console.error(e)
    return json({ error: 'failed' }, 500)
  }
})

async function handle(req: Request): Promise<Response> {
  const { createClient } = await import('npm:@supabase/supabase-js@2')
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data: row, error } = await db.from('app_keys').select('pub, priv, hook').eq('id', 1).single()
  if (error || !row) throw new Error(`app_keys: ${error?.message}`)
  let keys = row as Keys
  if (!row.pub) {
    const made = await makeKeys()
    // Only the first writer wins, so every device uses the same pair.
    await db.from('app_keys').update(made).eq('id', 1).is('pub', null)
    const again = await db.from('app_keys').select('pub, priv').eq('id', 1).single()
    keys = again.data as Keys
  }

  const url = new URL(req.url)
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {}
  const action = body.action || url.searchParams.get('action')

  if (action === 'key') return json({ key: keys.pub })

  // Members who did not mute the chat, or whose mute has run out.
  const awake = () => `muted.eq.false,muted_until.lt."${new Date().toISOString()}"`

  if (action === 'send') {
    if (req.headers.get('x-hook') !== row.hook) return json({ error: 'forbidden' }, 403)
    const { data: m } = await db.from('messages').select('id, chat_id, sender_id, kind, body, media_name').eq('id', body.id).single()
    if (!m || m.kind === 'system' || (m.kind === 'call' && m.body !== 'missed')) return json({ ok: true, sent: 0 })
    const [{ data: chat }, { data: sender }, { data: members }] = await Promise.all([
      db.from('chats').select('is_group, title').eq('id', m.chat_id).single(),
      db.from('profiles').select('name, phone, avatar_url').eq('id', m.sender_id).single(),
      db.from('chat_members').select('user_id, muted, muted_until, profiles(username)').eq('chat_id', m.chat_id).neq('user_id', m.sender_id),
    ])
    // Not muted (or the mute ran out), or named with @username in the message.
    const named = new Set([...(m.kind === 'text' ? m.body.matchAll(/@([a-z][a-z0-9_]{3,31})/g) : [])].map((x) => x[1]))
    const now = Date.now()
    const ids = (members ?? []).filter((x) => !x.muted || (x.muted_until && new Date(x.muted_until).getTime() < now)
      || named.has((x.profiles as unknown as { username: string | null } | null)?.username || '')).map((x) => x.user_id)
    if (!ids.length) return json({ ok: true, sent: 0 })
    const { data: subs } = await db.from('push_subs').select('endpoint, sub, lang').in('user_id', ids)
    const who = sender?.name || (sender?.phone ? '+' + sender.phone : 'Nuronchat')
    let sent = 0
    for (const s of subs ?? []) {
      const w = WORDS[s.lang as string] ?? WORDS.en
      let text = m.kind === 'call' ? w.missed : m.kind === 'location' ? w.location : m.kind === 'poll' ? `📊 ${m.body}` : m.kind === 'voice' ? w.voice : m.kind === 'video' ? (m.body ? `${w.video}: ${m.body}` : w.video) : m.kind === 'image' ? (m.body ? `${w.photo}: ${m.body}` : w.photo) : m.kind === 'file' ? `${w.file}: ${m.media_name || m.body}` : m.body
      if (text.length > 180) text = text.slice(0, 177) + '…'
      const data = chat?.is_group
        ? { title: chat.title || 'Nuronchat', body: `${who}: ${text}`, chat: m.chat_id, icon: null }
        : { title: who, body: text, chat: m.chat_id, icon: sender?.avatar_url || null }
      const res = await push(s.sub as Sub, data, keys).catch(() => null)
      if (res && (res.status === 404 || res.status === 410)) await db.from('push_subs').delete().eq('endpoint', s.endpoint)
      else if (res?.ok) sent++
    }
    return json({ ok: true, sent })
  }

  if (action === 'call') {
    if (req.headers.get('x-hook') !== row.hook) return json({ error: 'forbidden' }, 403)
    const { data: c } = await db.from('calls').select('id, chat_id, caller, callee, video, state').eq('id', body.id).single()
    if (!c || c.state !== 'ringing') return json({ ok: true, sent: 0 })
    const [{ data: caller }, { data: subs }] = await Promise.all([
      db.from('profiles').select('name, phone, avatar_url').eq('id', c.caller).single(),
      db.from('push_subs').select('endpoint, sub, lang').eq('user_id', c.callee),
    ])
    const who = caller?.name || (caller?.phone ? '+' + caller.phone : 'Nuronchat')
    let sent = 0
    for (const s of subs ?? []) {
      const w = WORDS[s.lang as string] ?? WORDS.en
      const data = { title: who, body: c.video ? w.vcall : w.call, chat: c.chat_id, call: c.id, icon: caller?.avatar_url || null }
      const res = await push(s.sub as Sub, data, keys, 60).catch(() => null)
      if (res && (res.status === 404 || res.status === 410)) await db.from('push_subs').delete().eq('endpoint', s.endpoint)
      else if (res?.ok) sent++
    }
    return json({ ok: true, sent })
  }

  if (action === 'gcall') {
    if (req.headers.get('x-hook') !== row.hook) return json({ error: 'forbidden' }, 403)
    const { data: g } = await db.from('gcalls').select('id, chat_id, started_by, video, ended_at').eq('id', body.id).single()
    if (!g || g.ended_at) return json({ ok: true, sent: 0 })
    const [{ data: chat }, { data: who }, { data: members }] = await Promise.all([
      db.from('chats').select('title').eq('id', g.chat_id).single(),
      db.from('profiles').select('name').eq('id', g.started_by).maybeSingle(),
      db.from('chat_members').select('user_id').eq('chat_id', g.chat_id).or(awake()).neq('user_id', g.started_by),
    ])
    const ids = (members ?? []).map((x) => x.user_id)
    if (!ids.length) return json({ ok: true, sent: 0 })
    const { data: subs } = await db.from('push_subs').select('endpoint, sub, lang').in('user_id', ids)
    let sent = 0
    for (const s of subs ?? []) {
      const w = WORDS[s.lang as string] ?? WORDS.en
      const data = { title: chat?.title || 'Nuronchat', body: `${who?.name || ''}: ${g.video ? w.gvcall : w.gcall}`, chat: g.chat_id, gcall: g.id, icon: null }
      const res = await push(s.sub as Sub, data, keys, 60).catch(() => null)
      if (res && (res.status === 404 || res.status === 410)) await db.from('push_subs').delete().eq('endpoint', s.endpoint)
      else if (res?.ok) sent++
    }
    return json({ ok: true, sent })
  }

  if (action === 'sweep') {
    if (req.headers.get('x-hook') !== row.hook) return json({ error: 'forbidden' }, 403)
    const now = new Date().toISOString()
    let removed = 0, files = 0
    const { data: old } = await db.from('messages').select('id, media_path, thumb, view_once').lt('expires_at', now).limit(500)
    if (old?.length) {
      const media = old.filter((m) => !m.view_once).flatMap((m) => [m.media_path, m.thumb]).filter((x): x is string => !!x)
      const once = old.filter((m) => m.view_once && m.media_path).map((m) => m.media_path as string)
      if (media.length) await db.storage.from('media').remove(media)
      if (once.length) await db.storage.from('once').remove(once)
      const { error: de } = await db.from('messages').delete().in('id', old.map((m) => m.id))
      if (de) throw new Error(`sweep: ${de.message}`)
      removed += old.length; files += media.length + once.length
    }
    // Statuses live 24 hours.
    const { data: st } = await db.from('statuses').select('id, media_path').lt('expires_at', now).limit(500)
    if (st?.length) {
      const sf = st.map((x) => x.media_path).filter((x): x is string => !!x)
      if (sf.length) await db.storage.from('status').remove(sf)
      const { error: se } = await db.from('statuses').delete().in('id', st.map((x) => x.id))
      if (se) throw new Error(`sweep statuses: ${se.message}`)
      removed += st.length; files += sf.length
    }
    // A view-once photo nobody opened in 14 days is gone for good.
    const { data: once } = await db.from('messages').select('id, media_path').eq('view_once', true).not('media_path', 'is', null)
      .lt('created_at', new Date(Date.now() - 14 * 86400e3).toISOString()).limit(500)
    if (once?.length) {
      await db.storage.from('once').remove(once.map((x) => x.media_path as string))
      const { error: ue } = await db.from('messages').update({ media_path: null }).in('id', once.map((x) => x.id))
      if (ue) throw new Error(`sweep once: ${ue.message}`)
      files += once.length
    }
    return json({ ok: true, removed, files })
  }

  return json({ error: 'unknown action' }, 400)
}
