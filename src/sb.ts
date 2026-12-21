import { createClient, type Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'

// Supabase project: both values are public by design (row-level security protects the data).
const SB_URL = import.meta.env.VITE_SUPABASE_URL || ''
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
export const configured = !!(SB_URL && KEY)
export const sb = createClient(SB_URL || 'http://localhost', KEY || 'none', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'nuronchat:auth' },
})

export type Profile = { id: string; phone: string | null; username?: string | null; name: string; bio: string; avatar_url: string | null; last_seen: string
  show_seen?: boolean; read_receipts?: boolean; group_add?: 'all' | 'contacts' | 'nobody'; photo_vis?: 'all' | 'contacts' | 'nobody' }
export type ChatRow = {
  id: string; is_group: boolean; title: string | null; avatar_url: string | null; last_message_at: string
  peer_id: string | null; peer_name: string | null; peer_avatar: string | null; peer_phone: string | null
  peer_seen: string | null; peer_read_at: string | null
  last_body: string | null; last_kind: string | null; last_sender: string | null; last_deleted: boolean | null
  unread: number; muted: boolean; pinned_at?: string | null; archived?: boolean; marked_unread?: boolean; favorite?: boolean
  channel?: boolean; my_role?: string
}
export type Message = {
  id: string; chat_id: string; sender_id: string | null; kind: 'text' | 'image' | 'file' | 'voice' | 'video' | 'call' | 'system' | 'location' | 'poll'
  body: string; media_path: string | null; media_name: string | null; media_size: number | null; duration?: number | null; fwd?: string | null; thumb?: string | null
  reply_to: string | null; edited_at: string | null; deleted: boolean; created_at: string; expires_at?: string | null
  link?: LinkInfo | null; poll?: Poll | null; view_once?: boolean; wave?: string | null; round?: boolean; played_at?: string | null
  pending?: boolean; failed?: boolean; localUrl?: string; localThumb?: string
}
export type Poll = { options: string[]; multi: boolean }
export type LinkInfo = { url: string; title: string; desc?: string; image?: string; site?: string }
export type Member = { user_id: string; role: string; last_read_at: string; profiles: Profile }

// Session and own profile, shared by every screen.
type State = { ready: boolean; session: Session | null; me: Profile | null }
let state: State = { ready: !configured, session: null, me: null }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
export const useAuth = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state)

export const loadMe = async () => {
  const uid = state.session?.user.id
  if (!uid) return set({ me: null })
  const { data } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle()
  const me = data as Profile | null
  // Photo hidden from everyone: profiles.avatar_url is empty, the real address is in my_avatar (only I can read it).
  if (me?.photo_vis === 'nobody') {
    const { data: a } = await sb.from('my_avatar').select('url').maybeSingle()
    me.avatar_url = (a?.url as string | undefined) || null
  }
  set({ me })
}

/** What to write to profiles for my photo, keeping it private when it is hidden from everyone. */
export const avatarFields = async (me: Profile, url: string | null) => {
  if (me.photo_vis !== 'nobody') return { avatar_url: url }
  if (url) await sb.from('my_avatar').upsert({ user_id: me.id, url })
  else await sb.from('my_avatar').delete().eq('user_id', me.id)
  return { avatar_url: null }
}
/** Who sees my profile photo. */
export const setPhotoVis = async (me: Profile, vis: 'all' | 'contacts' | 'nobody') => {
  if (vis === (me.photo_vis || 'all')) return
  if (vis === 'nobody') {
    if (me.avatar_url) { const { error } = await sb.from('my_avatar').upsert({ user_id: me.id, url: me.avatar_url }); if (error) throw error }
    const { error } = await sb.from('profiles').update({ photo_vis: vis, avatar_url: null }).eq('id', me.id); if (error) throw error
  } else {
    const { error } = await sb.from('profiles').update({ photo_vis: vis, avatar_url: me.avatar_url }).eq('id', me.id); if (error) throw error
    if (me.photo_vis === 'nobody') await sb.from('my_avatar').delete().eq('user_id', me.id)
  }
  await loadMe()
}

if (configured) {
  sb.auth.getSession().then(async ({ data }) => {
    state = { ...state, session: data.session }
    await loadMe()
    set({ ready: true })
  })
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'INITIAL_SESSION') return
    const changed = session?.user.id !== state.session?.user.id
    set({ session })
    if (changed) loadMe()
  })
}

// "Online": refresh last_seen while the app is open and visible, and join the presence room.
export const online = { ids: new Set<string>(), subs: new Set<() => void>() }
let presence: ReturnType<typeof sb.channel> | null = null
// With "last seen & online" hidden, mine is not sent and nobody else's is shown (as in WhatsApp).
let hideSeen = false
/** May I show this person's last seen? */
export const seenOk = (p?: { show_seen?: boolean } | null) => !hideSeen && !!p && p.show_seen !== false
export const startPresence = (uid: string, show = true) => {
  hideSeen = !show
  online.ids = new Set(); online.subs.forEach((f) => f())
  if (!show) return () => {}
  const beat = () => { if (document.visibilityState === 'visible') sb.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', uid).then() }
  beat()
  const iv = setInterval(beat, 60_000)
  document.addEventListener('visibilitychange', beat)
  presence = sb.channel('online', { config: { presence: { key: uid } } })
  presence
    .on('presence', { event: 'sync' }, () => {
      online.ids = new Set(Object.keys(presence!.presenceState()))
      online.subs.forEach((f) => f())
    })
    .subscribe((s) => { if (s === 'SUBSCRIBED') presence!.track({ at: Date.now() }) })
  return () => {
    clearInterval(iv)
    document.removeEventListener('visibilitychange', beat)
    if (presence) sb.removeChannel(presence)
    presence = null
  }
}
export const useOnline = (id: string | null | undefined) =>
  useSyncExternalStore((f) => (online.subs.add(f), () => online.subs.delete(f)), () => !hideSeen && !!id && online.ids.has(id))

// Signed links for chat media. Kept in localStorage for days, so the same link (and the browser's
// cached copy of the file) is reused after the app is reopened; asked for in batches, not one by one.
const LIFE = 7 * 86400
const STORE = 'nuronchat:urls'
const saved: Record<string, [string, number]> = (() => {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) || '{}') as Record<string, [string, number]>
    const now = Date.now()
    for (const k in all) if (all[k][1] - now < 86400e3) delete all[k]
    return all
  } catch { return {} }
})()
let saveT = 0
const persist = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(saved)) } catch { /* full */ } }, 500) }
const urls = new Map<string, Promise<string>>()
let queue: { path: string; ok: (u: string) => void; no: (e: unknown) => void }[] = []
const flush = async () => {
  const batch = queue; queue = []
  const { data, error } = await sb.storage.from('media').createSignedUrls(batch.map((b) => b.path), LIFE)
  const exp = Date.now() + LIFE * 1000
  batch.forEach((b, i) => {
    const u = data?.[i]?.signedUrl
    if (error || !u) { urls.delete(b.path); b.no(error || new Error('sign')); return }
    saved[b.path] = [u, exp]; b.ok(u)
  })
  persist()
}
export const mediaUrl = (path: string) => {
  let p = urls.get(path)
  if (!p) {
    const s = saved[path]
    p = s ? Promise.resolve(s[0]) : new Promise<string>((ok, no) => { if (!queue.length) setTimeout(flush, 20); queue.push({ path, ok, no }) })
    urls.set(path, p)
  }
  return p
}

export const uploadAvatar = async (uid: string, file: Blob) => {
  const path = `${uid}/${Date.now()}.jpg`
  const { error } = await sb.storage.from('avatars').upload(path, file, { contentType: 'image/jpeg', upsert: true })
  if (error) throw error
  return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl
}

/** Shrink a photo before upload: longest side `max` px, JPEG. */
export const shrink = (file: Blob, max: number, q = 0.85): Promise<Blob> =>
  new Promise((res, rej) => {
    const img = new Image()
    const u = URL.createObjectURL(file)
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(u)
      c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', q)
    }
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')) }
    img.src = u
  })

// People I blocked, shared by every screen.
let blocked = new Set<string>()
const blockSubs = new Set<() => void>()
const tell = () => blockSubs.forEach((f) => f())
export const loadBlocks = async () => {
  const { data } = await sb.from('blocks').select('blocked')
  blocked = new Set((data || []).map((x) => x.blocked as string)); tell()
}
export const useBlocked = (id?: string | null) =>
  useSyncExternalStore((f) => (blockSubs.add(f), () => blockSubs.delete(f)), () => !!id && blocked.has(id))
export const setBlock = async (id: string, on: boolean) => {
  const { error } = on ? await sb.from('blocks').insert({ blocked: id }) : await sb.from('blocks').delete().eq('blocked', id)
  if (error && error.code !== '23505') throw error
  blocked = new Set(blocked); if (on) blocked.add(id); else blocked.delete(id); tell()
}

/** How to show someone without a name yet: +phone or @username. */
export const handle = (p: { phone?: string | null; username?: string | null }) => (p.username ? '@' + p.username : p.phone ? '+' + p.phone : '')
export const USERNAME = /^[a-z][a-z0-9_]{3,31}$/

/** Mute a chat for me: `until` a time, `null` = until switched back on, `false` = sound back on. */
export const setMute = async (chat: string, uid: string, until: Date | null | false) => {
  const { error } = await sb.from('chat_members')
    .update({ muted: until !== false, muted_until: until ? until.toISOString() : null })
    .eq('chat_id', chat).eq('user_id', uid)
  if (error) throw error
}

/** Disappearing messages: the allowed times, in seconds, and how to say them. */
export const TTLS = [86400, 604800, 7776000] as const
export const ttlKey = (s: number) => (s === 86400 ? 'ttl1d' : s === 604800 ? 'ttl7d' : 'ttl90d') as 'ttl1d' | 'ttl7d' | 'ttl90d'
/** A system line: what it says, for the chat and the chat list. */
export const sysKey = (body: string) => (body === 'added' ? 'sysAdded' : body === 'joined' ? 'sysJoined' : body === 'pinned' ? 'sysPinned'
  : body.startsWith('ttl:') ? (body === 'ttl:0' ? 'sysTtlOff' : 'sysTtlOn') : 'sysCreated') as 'sysAdded' | 'sysJoined' | 'sysPinned' | 'sysTtlOff' | 'sysTtlOn' | 'sysCreated'
