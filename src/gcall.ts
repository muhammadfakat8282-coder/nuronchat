// Group calls: up to 6 people, every phone connected to every other (WebRTC mesh).
// A row in `gcalls` announces the call to the group (realtime + push). On the private channel "gcall:<id>",
// presence lists who is in the call; for each pair, the one with the smaller user id sends the offer.
// Signals carry `from` and `to`, so everyone ignores what is meant for someone else.
import { useSyncExternalStore } from 'react'
import { iceServers, isInCall } from './call'
import { sb } from './sb'

export const GMAX = 6
const RING_MS = 30_000

export type Person = { id: string; name: string; avatar: string | null }
export type Member = Person & { stream?: MediaStream; camOff?: boolean; muted?: boolean; state: 'connecting' | 'live' }
export type GCall = {
  id: string; chat: string; title: string; video: boolean
  phase: 'ringing' | 'joining' | 'live' | 'ended'
  since?: number; local?: MediaStream; muted: boolean; camOff: boolean; front: boolean
  peers: Record<string, Member>; from?: string; end?: 'full' | 'ended'
}
type Sig =
  | { t: 'sdp'; from: string; to: string; d: RTCSessionDescriptionInit }
  | { t: 'ice'; from: string; to: string; d: RTCIceCandidateInit }
  | { t: 'state'; from: string; camOff: boolean; muted: boolean }
type Row = { id: string; chat_id: string; started_by: string | null; video: boolean; created_at: string; ended_at: string | null }

let cur: GCall | null = null
const subs = new Set<() => void>()
const set = (c: GCall | null) => { cur = c; subs.forEach((f) => f()) }
const patch = (p: Partial<GCall>) => { if (cur) set({ ...cur, ...p }) }
// What we know about each connection, kept even before presence lists that person (an offer can come first).
const info = new Map<string, Partial<Member>>()
const patchPeer = (id: string, p: Partial<Member>) => {
  info.set(id, { ...info.get(id), ...p })
  if (!cur?.peers[id]) return
  set({ ...cur, peers: { ...cur.peers, [id]: { ...cur.peers[id], ...p } } })
}
export const useGCall = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => cur)
export const inGroupCall = () => !!cur && cur.phase !== 'ended' && cur.phase !== 'ringing'

let me: Person = { id: '', name: '', avatar: null }
let chan: ReturnType<typeof sb.channel> | null = null
const pcs = new Map<string, RTCPeerConnection>()
const pendingIce = new Map<string, RTCIceCandidateInit[]>()
let ringTimer = 0
let iceList: RTCIceServer[] = []
let ringTone = 0
// Calls already answered, left or said no to here: they do not ring again when the app comes back to the front.
const said = new Set<string>()

const send = (m: Sig) => chan?.send({ type: 'broadcast', event: 'sig', payload: m })

const media = (video: boolean, front = true) =>
  navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    // Several videos at once: keep each one small.
    video: video ? { facingMode: front ? 'user' : 'environment', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } : false,
  })

// ---------- one connection per other person ----------
const connect = async (peer: string, offer: boolean) => {
  if (pcs.has(peer) || !cur) return pcs.get(peer)!
  // Made and registered at once (ice servers fetched on joining), so two quick presence updates make one connection.
  const pc = new RTCPeerConnection({ iceServers: iceList })
  pcs.set(peer, pc)
  cur.local?.getTracks().forEach((t) => pc.addTrack(t, cur!.local!))
  // A new stream object per arriving track, so the <video> element is given it afresh and starts playing.
  const tracks: MediaStreamTrack[] = []
  pc.ontrack = (e) => {
    tracks.push(e.track)
    e.track.onunmute = () => patchPeer(peer, { stream: new MediaStream(tracks) })
    patchPeer(peer, { stream: new MediaStream(tracks) })
  }
  pc.onicecandidate = (e) => { if (e.candidate) send({ t: 'ice', from: me.id, to: peer, d: e.candidate.toJSON() }) }
  pc.onconnectionstatechange = () => {
    if (pcs.get(peer) !== pc) return
    if (pc.connectionState === 'connected') {
      patchPeer(peer, { state: 'live' })
      if (cur && cur.phase !== 'live') patch({ phase: 'live', since: cur.since ?? Date.now() })
    } else if (pc.connectionState === 'failed') drop(peer)
  }
  if (offer) {
    await pc.setLocalDescription(await pc.createOffer())
    send({ t: 'sdp', from: me.id, to: peer, d: pc.localDescription!.toJSON() })
  }
  return pc
}

const drop = (peer: string) => {
  pcs.get(peer)?.close(); pcs.delete(peer); pendingIce.delete(peer); info.delete(peer)
  if (!cur?.peers[peer]) return
  const peers = { ...cur.peers }; delete peers[peer]
  set({ ...cur, peers })
}

const flush = async (peer: string) => {
  const pc = pcs.get(peer)
  if (!pc?.remoteDescription) return
  for (const c of pendingIce.get(peer)?.splice(0) || []) await pc.addIceCandidate(c).catch(() => {})
}

const onSig = async (m: Sig) => {
  if (!cur || m.from === me.id) return
  if (m.t === 'state') return patchPeer(m.from, { camOff: m.camOff, muted: m.muted })
  if (m.to !== me.id) return
  if (m.t === 'sdp') {
    if (m.d.type === 'offer') {
      const pc = pcs.get(m.from) ?? (await connect(m.from, false))
      await pc.setRemoteDescription(m.d)
      await flush(m.from)
      await pc.setLocalDescription(await pc.createAnswer())
      send({ t: 'sdp', from: me.id, to: m.from, d: pc.localDescription!.toJSON() })
    } else {
      const pc = pcs.get(m.from)
      if (pc && !pc.currentRemoteDescription) { await pc.setRemoteDescription(m.d); await flush(m.from) }
    }
  } else if (m.t === 'ice') {
    const pc = pcs.get(m.from)
    if (pc?.remoteDescription) await pc.addIceCandidate(m.d).catch(() => {})
    else pendingIce.set(m.from, [...(pendingIce.get(m.from) || []), m.d])
  }
}

// Presence: who is in the call now. New people are connected (smaller id offers); people who left are dropped.
const onPresence = () => {
  if (!chan || !cur) return
  const state = chan.presenceState<Person>()
  const here = new Map<string, Person>()
  for (const list of Object.values(state)) for (const p of list) if (p.id !== me.id) here.set(p.id, { id: p.id, name: p.name, avatar: p.avatar })
  for (const id of Object.keys(cur.peers)) if (!here.has(id)) drop(id)
  const peers = { ...cur.peers }
  for (const [id, p] of here) if (!peers[id]) peers[id] = { state: 'connecting', ...info.get(id), ...p }
  set({ ...cur, peers })
  for (const id of here.keys()) if (!pcs.has(id) && me.id < id) connect(id, true)
  sendState()
}

const sendState = () => { if (cur) send({ t: 'state', from: me.id, camOff: cur.camOff, muted: cur.muted }) }

// ---------- sounds ----------
let ac: AudioContext | null = null
const beep = (f: number[], ms: number) => {
  try {
    ac ??= new AudioContext()
    if (ac.state === 'suspended') ac.resume()
    const g = ac.createGain(); g.gain.value = 0.08; g.connect(ac.destination)
    const t0 = ac.currentTime
    f.forEach((hz, i) => { const o = ac!.createOscillator(); o.frequency.value = hz; o.connect(g); o.start(t0 + (i * ms) / 1000 / f.length); o.stop(t0 + ((i + 1) * ms) / 1000 / f.length) })
  } catch { /* no audio */ }
}
const ring = (on: boolean) => {
  clearInterval(ringTone); ringTone = 0; navigator.vibrate?.(0)
  if (!on) return
  const go = () => { beep([880, 660, 880, 660], 900); navigator.vibrate?.([400, 200, 400]) }
  go(); ringTone = window.setInterval(go, 2500)
}

// ---------- joining and leaving ----------
/** Join the call's channel. `fresh` = the call was just started or just rang here; an older call found empty is
 *  stale (everyone left without closing it): it is closed and 'stale' is returned, so a new call can start. */
const enter = async (row: Row, title: string, video: boolean, fresh: boolean): Promise<string | null> => {
  let local: MediaStream
  try { local = await media(video) } catch {
    try { local = await media(false); video = false } catch { set(null); return 'denied' }
  }
  set({ id: row.id, chat: row.chat_id, title, video, phase: 'joining', local, muted: false, camOff: false, front: true, peers: {} })
  iceList = await iceServers()
  await sb.realtime.setAuth()
  const ch = sb.channel(`gcall:${row.id}`, { config: { private: true, broadcast: { self: false }, presence: { key: me.id } } })
  chan = ch
  let synced: () => void = () => {}
  const firstSync = new Promise<void>((r) => { synced = r; setTimeout(r, 2500) })
  ch.on('broadcast', { event: 'sig' }, ({ payload }) => { if (chan === ch) onSig(payload as Sig) })
    .on('presence', { event: 'sync' }, () => { synced(); if (chan === ch) onPresence() })
  return new Promise((done) => {
    let first = true
    ch.subscribe(async (s) => {
      if (chan !== ch) return
      // Could not open the channel at all: give up instead of waiting forever.
      if (first && (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT')) {
        first = false; chan = null; sb.removeChannel(ch)
        cur?.local?.getTracks().forEach((t) => t.stop()); set(null); done('error'); return
      }
      if (s !== 'SUBSCRIBED') return
      // A reconnect later on only shows up again in presence.
      if (!first) { ch.track({ id: me.id, name: me.name, avatar: me.avatar }); return }
      first = false
      // Who is already here? Wait for the first presence list, then count the others before showing up.
      await firstSync
      const others = Object.keys(ch.presenceState()).filter((k) => k !== me.id).length
      if (others >= GMAX - 1) { finish('full'); done('full'); return }
      if (!others && !fresh) {
        await sb.from('gcalls').update({ ended_at: new Date().toISOString() }).eq('id', row.id).is('ended_at', null)
        chan = null; sb.removeChannel(ch)
        cur?.local?.getTracks().forEach((t) => t.stop())
        set(null); done('stale'); return
      }
      await ch.track({ id: me.id, name: me.name, avatar: me.avatar })
      if (cur?.id === row.id && cur.phase === 'joining' && !others) patch({ phase: 'live', since: Date.now() })
      done(null)
    })
  })
}

const finish = (end: 'full' | 'ended') => {
  const c = cur
  if (!c || c.phase === 'ended') return
  said.add(c.id)
  ring(false); clearTimeout(ringTimer)
  for (const id of [...pcs.keys()]) { pcs.get(id)?.close(); pcs.delete(id) }
  pendingIce.clear(); info.clear()
  c.local?.getTracks().forEach((t) => t.stop())
  const ch = chan; chan = null
  if (ch) {
    // The last one out closes the call for the group.
    const alone = Object.keys(ch.presenceState()).filter((k) => k !== me.id).length === 0
    if (alone && end === 'ended' && c.phase !== 'ringing') sb.from('gcalls').update({ ended_at: new Date().toISOString() }).eq('id', c.id).is('ended_at', null).then()
    ch.untrack().finally(() => setTimeout(() => sb.removeChannel(ch), 300))
  }
  beep([480, 0, 480], 700)
  set({ ...c, phase: 'ended', end, local: undefined, peers: {} })
  setTimeout(() => { if (cur?.id === c.id && cur.phase === 'ended') set(null) }, 1600)
}

/** The open call in this group, if any (started in the last 6 hours and not ended). */
export const openCall = async (chat: string): Promise<Row | null> => {
  const { data } = await sb.from('gcalls').select('*').eq('chat_id', chat).is('ended_at', null)
    .gt('created_at', new Date(Date.now() - 6 * 3600e3).toISOString()).order('created_at', { ascending: false }).limit(1)
  return (data?.[0] as Row) || null
}

/** Start a call in a group, or join the one already going there. */
export const startGroupCall = async (chat: string, title: string, video: boolean): Promise<string | null> => {
  if ((cur && cur.phase !== 'ended') || isInCall()) return 'busy'
  const open = await openCall(chat)
  if (open) {
    const err = await enter(open, title, open.video || video, false)
    if (err !== 'stale') return err
  }
  const { data, error } = await sb.from('gcalls').insert({ chat_id: chat, video }).select('*').single()
  if (error || !data) return 'error'
  sb.from('messages').insert({ chat_id: chat, sender_id: me.id, kind: 'call', body: 'group', media_name: video ? 'video' : null }).then()
  return enter(data as Row, title, video, true)
}

export const acceptGroup = async () => {
  const c = cur
  if (!c || c.phase !== 'ringing') return null
  ring(false); clearTimeout(ringTimer)
  const row = await openCall(c.chat)
  if (!row || row.id !== c.id) { set(null); return 'gone' }
  return enter(row, c.title, c.video, true)
}
export const declineGroup = () => { if (cur?.phase === 'ringing') { said.add(cur.id); ring(false); clearTimeout(ringTimer); set(null) } }
export const leaveGroup = () => finish('ended')

export const gToggleMute = () => {
  if (!cur?.local) return
  const muted = !cur.muted
  cur.local.getAudioTracks().forEach((t) => (t.enabled = !muted))
  patch({ muted }); sendState()
}
export const gToggleCam = () => {
  if (!cur?.local) return
  const camOff = !cur.camOff
  cur.local.getVideoTracks().forEach((t) => (t.enabled = !camOff))
  patch({ camOff }); sendState()
}
export const gFlipCam = async () => {
  const c = cur
  if (!c?.local || !c.video) return
  const front = !c.front
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: front ? 'user' : 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } } })
    const track = s.getVideoTracks()[0]
    track.enabled = !c.camOff
    for (const pc of pcs.values()) await pc.getSenders().find((x) => x.track?.kind === 'video')?.replaceTrack(track)
    const old = c.local.getVideoTracks()[0]
    if (old) { c.local.removeTrack(old); old.stop() }
    c.local.addTrack(track)
    patch({ front, local: c.local })
  } catch { /* only one camera */ }
}

// ---------- incoming ----------
const ringIn = async (r: Row) => {
  if (r.ended_at || r.started_by === me.id || said.has(r.id)) return
  if (Date.now() - new Date(r.created_at).getTime() > RING_MS) return
  if ((cur && cur.phase !== 'ended') || isInCall()) return
  const [{ data: ch }, { data: p }] = await Promise.all([
    sb.from('chats').select('title, muted:chat_members!inner(muted, muted_until)').eq('id', r.chat_id).eq('chat_members.user_id', me.id).single(),
    sb.from('profiles').select('name').eq('id', r.started_by || '').maybeSingle(),
  ])
  const mm = (ch as { muted?: { muted: boolean; muted_until: string | null }[] } | null)?.muted?.[0]
  const muted = mm?.muted && (!mm.muted_until || new Date(mm.muted_until) > new Date())
  if (muted || (cur && cur.phase !== 'ended')) return
  set({ id: r.id, chat: r.chat_id, title: ch?.title || '', video: r.video, phase: 'ringing', muted: false, camOff: false, front: true, peers: {}, from: p?.name || '' })
  ring(true)
  ringTimer = window.setTimeout(() => { if (cur?.id === r.id && cur.phase === 'ringing') { ring(false); set(null) } }, RING_MS - (Date.now() - new Date(r.created_at).getTime()))
}

/** Listen for group calls in my groups while the app is open. */
export const watchGroupCalls = (user: Person) => {
  me = user
  const ch = sb.channel(`gcalls:${user.id}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'gcalls' }, (e) => ringIn(e.new as Row))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'gcalls' }, (e) => {
      const r = e.new as Row
      if (cur?.id === r.id && cur.phase === 'ringing' && r.ended_at) { ring(false); clearTimeout(ringTimer); set(null) }
    })
    .subscribe((s) => { if (s === 'SUBSCRIBED') check() })
  // Opened (or brought back) while a group call is still ringing, e.g. from its notification: ring here too.
  const check = async () => {
    if (document.visibilityState !== 'visible' || (cur && cur.phase !== 'ended')) return
    const { data } = await sb.from('gcalls').select('*').is('ended_at', null).neq('started_by', user.id)
      .gt('created_at', new Date(Date.now() - RING_MS).toISOString()).order('created_at', { ascending: false }).limit(1)
    if (data?.[0]) ringIn(data[0] as Row)
  }
  document.addEventListener('visibilitychange', check)
  const leave = () => { if (cur && cur.phase !== 'ended' && cur.phase !== 'ringing') finish('ended') }
  addEventListener('pagehide', leave)
  return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', check); removeEventListener('pagehide', leave); leave() }
}
export const setGroupCallMe = (user: Person) => { me = user }
