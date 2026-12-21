import { nick } from './nicks'
// Voice and video calls, one-to-one over WebRTC.
// A row in `calls` rings the other person (realtime here, push when the app is closed). The two phones then
// exchange connection details on the private broadcast channel "call:<id>":
//   callee accepts -> 'ready' -> caller sends the offer -> callee answers; 'ice' both ways; 'bye' hangs up.
// The caller leaves a line in the chat when the call ends (kind 'call', body = outcome, duration = seconds).
import { useSyncExternalStore } from 'react'
import { inGroupCall } from './gcall'
import { t } from './i18n'
import { sb } from './sb'

export type Peer = { id: string; name: string; avatar: string | null }
export type Phase = 'ringing' | 'connecting' | 'live' | 'ended'
export type Call = {
  id: string; chat: string; peer: Peer; video: boolean; dir: 'out' | 'in'; phase: Phase
  since?: number; muted: boolean; camOff: boolean; peerCamOff: boolean; front: boolean
  local?: MediaStream; remote?: MediaStream; end?: string
}
type Sig = { t: 'ready' } | { t: 'hello' } | { t: 'sdp'; d: RTCSessionDescriptionInit } | { t: 'ice'; d: RTCIceCandidateInit } | { t: 'bye' } | { t: 'cam'; off: boolean }
type Row = { id: string; chat_id: string; caller: string; callee: string; video: boolean; state: string; created_at: string }

const RING_MS = 45_000
let cur: Call | null = null
const subs = new Set<() => void>()
const set = (c: Call | null) => { cur = c; subs.forEach((f) => f()) }
const patch = (p: Partial<Call>) => { if (cur) set({ ...cur, ...p }) }
export const isInCall = () => !!cur && cur.phase !== 'ended'
export const useCall = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => cur)

let me = ''
let pc: RTCPeerConnection | null = null
let chan: ReturnType<typeof sb.channel> | null = null
let pendingIce: RTCIceCandidateInit[] = []
let ringTimer = 0, dropTimer = 0
let logged = false
let ice: RTCIceServer[] | null = null

// ---------- sounds ----------
let ac: AudioContext | null = null
let tone = 0
const beep = (f: number[], ms: number) => {
  try {
    ac ??= new AudioContext()
    if (ac.state === 'suspended') ac.resume()
    const g = ac.createGain(); g.gain.value = 0.08; g.connect(ac.destination)
    const t0 = ac.currentTime
    f.forEach((hz, i) => {
      const o = ac!.createOscillator(); o.frequency.value = hz; o.connect(g)
      o.start(t0 + (i * ms) / 1000 / f.length); o.stop(t0 + ((i + 1) * ms) / 1000 / f.length)
    })
  } catch { /* no audio */ }
}
const ring = (kind: 'in' | 'out' | null) => {
  clearInterval(tone); tone = 0
  navigator.vibrate?.(0)
  if (!kind) return
  const go = () => {
    if (kind === 'out') beep([425], 1000)
    else { beep([880, 660, 880, 660], 900); navigator.vibrate?.([400, 200, 400]) }
  }
  go(); tone = window.setInterval(go, kind === 'out' ? 4000 : 2500)
}

// ---------- media ----------
const media = (video: boolean, front = true) =>
  navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: video ? { facingMode: front ? 'user' : 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
  })

export const iceServers = async () => {
  if (ice) return ice
  try {
    const { data } = await sb.functions.invoke('turn')
    if (data?.iceServers?.length) return (ice = data.iceServers as RTCIceServer[])
  } catch { /* fall back */ }
  return [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]
}

const send = (m: Sig) => chan?.send({ type: 'broadcast', event: 'sig', payload: m })

const makePc = async () => {
  const p = new RTCPeerConnection({ iceServers: await iceServers() })
  pc = p
  cur?.local?.getTracks().forEach((t) => p.addTrack(t, cur!.local!))
  const remote = new MediaStream()
  patch({ remote })
  p.ontrack = (e) => { remote.addTrack(e.track); patch({ remote }) }
  p.onicecandidate = (e) => { if (e.candidate) send({ t: 'ice', d: e.candidate.toJSON() }) }
  p.onconnectionstatechange = () => {
    if (pc !== p || !cur) return
    const s = p.connectionState
    if (s === 'connected') {
      clearTimeout(dropTimer)
      if (cur.phase !== 'live') { ring(null); patch({ phase: 'live', since: cur.since ?? Date.now() }) }
    } else if (s === 'disconnected') {
      clearTimeout(dropTimer); dropTimer = window.setTimeout(() => finish('ended', true), 12_000)
    } else if (s === 'failed') finish(cur.since ? 'ended' : 'failed', true)
  }
  return p
}

const flushIce = async () => {
  if (!pc?.remoteDescription) return
  for (const c of pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {})
}

const onSig = async (m: Sig) => {
  const c = cur
  if (!c) return
  if (m.t === 'bye') return finish(c.since ? 'ended' : c.dir === 'out' ? 'declined' : 'missed', false)
  if (m.t === 'cam') return patch({ peerCamOff: m.off })
  if (m.t === 'hello' && c.dir === 'in' && c.phase === 'connecting' && !pc) return send({ t: 'ready' })
  if (m.t === 'ready' && c.dir === 'out' && !pc) {
    ring(null); clearTimeout(ringTimer)
    patch({ phase: 'connecting' })
    const p = await makePc()
    await p.setLocalDescription(await p.createOffer())
    send({ t: 'sdp', d: p.localDescription!.toJSON() })
    return
  }
  if (m.t === 'sdp') {
    if (m.d.type === 'offer' && c.dir === 'in') {
      const p = pc ?? (await makePc())
      await p.setRemoteDescription(m.d)
      await flushIce()
      await p.setLocalDescription(await p.createAnswer())
      send({ t: 'sdp', d: p.localDescription!.toJSON() })
    } else if (m.d.type === 'answer' && pc && c.dir === 'out') {
      await pc.setRemoteDescription(m.d)
      await flushIce()
    }
    return
  }
  if (m.t === 'ice') {
    if (pc?.remoteDescription) await pc.addIceCandidate(m.d).catch(() => {})
    else pendingIce.push(m.d)
  }
}

const join = async (id: string, onReady: () => void) => {
  await sb.realtime.setAuth()
  const ch = sb.channel(`call:${id}`, { config: { private: true, broadcast: { self: false } } })
  chan = ch
  ch.on('broadcast', { event: 'sig' }, ({ payload }) => { if (chan === ch) onSig(payload as Sig) })
    .subscribe((s) => { if (s === 'SUBSCRIBED') onReady() })
}

// ---------- ending ----------
const logCall = async (c: Call, outcome: string) => {
  if (logged || c.dir !== 'out') return
  logged = true
  const duration = c.since && outcome === 'ended' ? Math.round((Date.now() - c.since) / 1000) : null
  await sb.from('messages').insert({ chat_id: c.chat, sender_id: me, kind: 'call', body: outcome, duration, media_name: c.video ? 'video' : null })
}

/** End the call here. `tell` also tells the other side (state in the table and 'bye' on the channel). */
const finish = async (outcome: string, tell: boolean) => {
  const c = cur
  if (!c || c.phase === 'ended') return
  ring(null); clearTimeout(ringTimer); clearTimeout(dropTimer)
  if (tell) send({ t: 'bye' })
  if (tell) {
    // Still ringing: missed (caller gave up) or declined. Answered: ended or failed.
    const ringing = c.phase === 'ringing'
    const state = ringing ? (outcome === 'declined' ? 'declined' : 'missed') : outcome === 'failed' ? 'failed' : 'ended'
    sb.from('calls').update({ state }).eq('id', c.id).eq('state', ringing ? 'ringing' : 'accepted').then()
  }
  logCall(c, outcome === 'busy' ? 'missed' : outcome)
  c.local?.getTracks().forEach((t) => t.stop())
  pc?.close(); pc = null
  const ch = chan; chan = null
  if (ch) setTimeout(() => sb.removeChannel(ch), 500)
  pendingIce = []
  if (outcome !== 'ended' || !c.since) beep([480, 0, 480], 700)
  set({ ...c, phase: 'ended', end: outcome, local: undefined })
  setTimeout(() => { if (cur?.id === c.id && cur.phase === 'ended') set(null) }, 1600)
}

// ---------- actions ----------
export const startCall = async (chat: string, peer: Peer, video: boolean): Promise<string | null> => {
  if ((cur && cur.phase !== 'ended') || inGroupCall()) return 'busy'
  let local: MediaStream
  try { local = await media(video) } catch { return 'denied' }
  const { data, error } = await sb.from('calls').insert({ chat_id: chat, callee: peer.id, video }).select('id').single()
  if (error || !data) { local.getTracks().forEach((t) => t.stop()); return 'error' }
  logged = false
  set({ id: data.id, chat, peer, video, dir: 'out', phase: 'ringing', muted: false, camOff: false, peerCamOff: false, front: true, local })
  ring('out')
  iceServers()
  ringTimer = window.setTimeout(() => finish('missed', true), RING_MS)
  await join(data.id, () => send({ t: 'hello' }))
  return null
}

export const accept = async () => {
  const c = cur
  if (!c || c.dir !== 'in' || c.phase !== 'ringing') return
  ring(null); clearTimeout(ringTimer)
  let local: MediaStream
  try { local = await media(c.video) } catch {
    try { local = await media(false) } catch { finish('declined', true); return 'denied' }
  }
  patch({ phase: 'connecting', local, video: c.video && local.getVideoTracks().length > 0 })
  const { data } = await sb.from('calls').update({ state: 'accepted' }).eq('id', c.id).eq('state', 'ringing').select('id')
  if (!data?.length) { local.getTracks().forEach((t) => t.stop()); set(null); return 'gone' }
  await join(c.id, () => send({ t: 'ready' }))
}

export const decline = () => { if (cur?.dir === 'in' && cur.phase === 'ringing') finish('declined', true) }
export const hangUp = () => { if (cur) finish(cur.since ? 'ended' : cur.dir === 'out' && cur.phase === 'ringing' ? 'missed' : 'ended', true) }

export const toggleMute = () => {
  if (!cur?.local) return
  const muted = !cur.muted
  cur.local.getAudioTracks().forEach((t) => (t.enabled = !muted))
  patch({ muted })
}
export const toggleCam = () => {
  if (!cur?.local) return
  const camOff = !cur.camOff
  cur.local.getVideoTracks().forEach((t) => (t.enabled = !camOff))
  send({ t: 'cam', off: camOff })
  patch({ camOff })
}
export const flipCam = async () => {
  const c = cur
  if (!c?.local || !c.video) return
  const front = !c.front
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: front ? 'user' : 'environment' } } })
    const track = s.getVideoTracks()[0]
    track.enabled = !c.camOff
    const old = c.local.getVideoTracks()[0]
    await pc?.getSenders().find((x) => x.track?.kind === 'video')?.replaceTrack(track)
    if (old) { c.local.removeTrack(old); old.stop() }
    c.local.addTrack(track)
    patch({ front, local: c.local })
  } catch { /* only one camera */ }
}

// ---------- incoming ----------
const ringIn = async (r: Row) => {
  if (r.callee !== me || r.state !== 'ringing') return
  if (Date.now() - new Date(r.created_at).getTime() > RING_MS) return
  if (cur && cur.id === r.id) return
  if ((cur && cur.phase !== 'ended') || inGroupCall()) { sb.from('calls').update({ state: 'busy' }).eq('id', r.id).eq('state', 'ringing').then(); return }
  const { data: p } = await sb.from('profiles').select('id, name, phone, avatar_url').eq('id', r.caller).single()
  const peer: Peer = { id: r.caller, name: nick(r.caller) || p?.name || (p?.phone ? '+' + p.phone : '…'), avatar: p?.avatar_url ?? null }
  logged = false
  set({ id: r.id, chat: r.chat_id, peer, video: r.video, dir: 'in', phase: 'ringing', muted: false, camOff: false, peerCamOff: false, front: true })
  ring('in')
  ringTimer = window.setTimeout(() => { if (cur?.id === r.id && cur.phase === 'ringing') { ring(null); set(null) } }, RING_MS - (Date.now() - new Date(r.created_at).getTime()))
}

const onUpdate = (r: Row) => {
  const c = cur
  if (!c || c.id !== r.id || c.phase === 'ended') return
  if (c.dir === 'in' && c.phase === 'ringing' && r.state !== 'ringing') {
    // Answered on another device, or the caller gave up.
    ring(null); clearTimeout(ringTimer); set(null); return
  }
  if (c.dir === 'out' && ['declined', 'busy', 'missed', 'failed'].includes(r.state) && !c.since) finish(r.state, false)
  else if (r.state === 'ended') finish('ended', false)
}

const checkRinging = async () => {
  if (!me || (cur && cur.phase !== 'ended')) return
  const { data } = await sb.from('calls').select('*').eq('callee', me).eq('state', 'ringing')
    .gt('created_at', new Date(Date.now() - RING_MS).toISOString()).order('created_at', { ascending: false }).limit(1)
  if (data?.[0]) ringIn(data[0] as Row)
}

/** Listen for calls to and from me while the app is open. */
export const watchCalls = (uid: string) => {
  me = uid
  const ch = sb.channel(`calls:${uid}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls', filter: `callee=eq.${uid}` }, (e) => ringIn(e.new as Row))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `callee=eq.${uid}` }, (e) => onUpdate(e.new as Row))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `caller=eq.${uid}` }, (e) => onUpdate(e.new as Row))
    .subscribe((s) => { if (s === 'SUBSCRIBED') checkRinging() })
  const vis = () => { if (document.visibilityState === 'visible') checkRinging() }
  document.addEventListener('visibilitychange', vis)
  const leave = () => { if (cur && cur.phase !== 'ended') hangUp() }
  addEventListener('pagehide', leave)
  return () => {
    sb.removeChannel(ch)
    document.removeEventListener('visibilitychange', vis)
    removeEventListener('pagehide', leave)
    if (cur && cur.phase !== 'ended') hangUp()
  }
}

/** A call line in the chat, from the reader's side: "Outgoing call", "Missed call", ... */
export const callText = (body: string, mine: boolean, video: boolean) => {
  if (body === 'group') return t(video ? 'gcallVideo' : 'groupCall')
  const k = body === 'missed' ? (mine ? 'callNoAnswer' : 'callMissed') : body === 'declined' ? 'callDeclined'
    : body === 'failed' ? 'callFailed' : video ? (mine ? 'vcallOut' : 'vcallIn') : mine ? 'callOut' : 'callIn'
  return t(k)
}
