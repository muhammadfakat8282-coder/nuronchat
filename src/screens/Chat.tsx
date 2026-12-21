import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fmtDay, fmtSeen, fmtTime, getLang, t, useLang, type Key } from '../i18n'
import { mediaUrl, sb, type Poll, seenOk, setBlock, shrink, sysKey, ttlKey, useBlocked, useOnline, type ChatRow, type LinkInfo, type Member, type Message, type Profile } from '../sb'
import { Avatar, fmtSize, Header, Hi, Icon, MuteSheet, Ticks, toast } from '../ui'
import { callText, startCall } from '../call'
import { chatName } from './ChatList'
import { MsgMenu, type Action } from './MsgMenu'
import { getDraft, setDraft as saveDraft } from '../drafts'
import { cacheMsgs, cachedMsgs } from '../msgcache'
import { nick } from '../nicks'
import { audioMode, claim, isCurrent, release } from '../audio'
import { RoundRec } from './Round'
import { PhotoEdit } from './PhotoEdit'
import { openCall, startGroupCall, useGCall } from '../gcall'
import { ProfileSheet } from './People'

const PAGE = 50
/** In Persian the verb follows "شما" (you): "شما ... کردید", not "کرد". */
const sysLine = (s: string, mine: boolean) => (mine && getLang() === 'fa' ? s.replace(/(کرد|پیوست|ساخت)(?=\s*(\(|$))/, '$1ید') : s)
const uuid = () => crypto.randomUUID()

const URL_RE = /https?:\/\/[^\s<]+[^\s<.,:;"')\]!?]/
/** Text with clickable links and @mentions of chat members, built from text nodes only. */
const Linked = ({ s, users, onUser }: { s: string; users?: Map<string, string>; onUser?: (id: string) => void }) => {
  const parts = s.split(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?]|@[a-z][a-z0-9_]{3,31})/g)
  return <>{parts.map((p, i) => {
    if (!(i % 2)) return <Fragment key={i}>{p}</Fragment>
    if (p[0] !== '@') return <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a>
    const id = users?.get(p.slice(1))
    return id ? <button key={i} className="mention" onClick={() => onUser?.(id)}>{p}</button> : <Fragment key={i}>{p}</Fragment>
  })}</>
}

const previews = new Map<string, Promise<LinkInfo | null>>()
/** A link's title, text and picture, asked from the `preview` function once per address. */
const getPreview = (url: string) => {
  let p = previews.get(url)
  if (!p) {
    p = sb.functions.invoke('preview', { body: { url } })
      .then(({ data }) => (data?.title ? { url, title: data.title, desc: data.desc || '', image: data.image || '', site: data.site || '' } : null))
      .catch(() => null)
    previews.set(url, p)
  }
  return p
}
const LinkCard = ({ l, onClose }: { l: LinkInfo; onClose?: () => void }) => (
  <a className={`lcard${onClose ? ' draft' : ''}`} href={l.url} target="_blank" rel="noopener noreferrer" onClick={(e) => { if (onClose) e.preventDefault() }}>
    {l.image && <img src={l.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
    <span className="lc-t">
      {l.site && <small className="ell">{l.site}</small>}
      <b dir="auto">{l.title}</b>
      {l.desc && <span dir="auto">{l.desc}</span>}
    </span>
    {onClose && <button className="icon" onClick={(e) => { e.preventDefault(); onClose() }} aria-label="close"><Icon n="close" size={16} /></button>}
  </a>
)

const Media = ({ m, onOpen }: { m: Message; onOpen: (src: string) => void }) => {
  const [src, setSrc] = useState(m.localUrl || '')
  useEffect(() => { if (!m.localUrl && m.media_path) mediaUrl(m.media_path).then(setSrc).catch(() => {}) }, [m.media_path, m.localUrl])
  if (m.kind === 'image') return (
    <button className="img" onClick={() => src && onOpen(src)} aria-label={t('photo')}>
      {src ? <img src={src} alt="" loading="lazy" /> : <span className="img-ph" />}
    </button>
  )
  return (
    <a className="fileb" href={src || undefined} target="_blank" rel="noopener noreferrer" download={m.media_name || undefined}>
      <span className="fi"><Icon n="file" /></span>
      <span><b className="ell">{m.media_name || t('file')}</b><small dir="ltr">{m.media_size ? fmtSize(m.media_size) : ''}</small></span>
    </a>
  )
}

const fmtDur = (sec: number) => { const n = Math.max(0, Math.round(sec)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` }

/** What a message is, in one short line (quotes, reply bar). */
const snippet = (m: Message) => (m.deleted ? t('deleted') : m.view_once ? `① ${t('photo')}` : m.kind === 'poll' ? `📊 ${m.body}` : m.kind === 'image' ? t('photo') : m.kind === 'video' ? (m.round ? `⏺ ${t('roundVideo')}` : `🎬 ${t('video')}`) : m.kind === 'voice' ? `🎤 ${t('voice')}` : m.kind === 'call' ? `📞 ${t(m.media_name === 'video' ? 'videoCall' : 'call')}` : m.kind === 'location' ? `📍 ${t('location')}` : m.kind === 'file' ? m.media_name || t('file') : m.body)

/** Loudness samples (0..1, taken while recording) as a waveform: up to 48 bars, one letter each (a quiet .. z loud). */
const toWave = (lv: number[]) => {
  if (lv.length < 3) return null
  const n = Math.min(48, lv.length)
  const bars = Array.from({ length: n }, (_, i) => Math.max(...lv.slice(Math.floor((i * lv.length) / n), Math.max(Math.floor(((i + 1) * lv.length) / n), Math.floor((i * lv.length) / n) + 1))))
  const top = Math.max(0.02, ...bars)
  return bars.map((b) => String.fromCharCode(97 + Math.round(Math.sqrt(Math.min(1, b / top)) * 25))).join('')
}
/** Bar heights (0..1) of a voice message; old notes without a waveform get a calm made-up one from their id. */
const waveBars = (m: Message) => {
  if (m.wave) return [...m.wave].map((c) => (c.charCodeAt(0) - 97) / 25)
  let h = 0
  for (const c of m.id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return Array.from({ length: 40 }, () => { h = (h * 1103515245 + 12345) >>> 0; return 0.25 + ((h >>> 16) % 100) / 220 })
}

type Meter = { levels: number[]; an?: AnalyserNode; buf?: Float32Array<ArrayBuffer>; last: number }
type Rec = { mr: MediaRecorder; chunks: Blob[]; stream: MediaStream; at: number; keep: boolean; stopMeter: () => void } & Meter
const rms = (an: AnalyserNode, buf: Float32Array<ArrayBuffer>) => {
  an.getFloatTimeDomainData(buf)
  let s = 0
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
  return Math.sqrt(s / buf.length)
}

/** The live waveform while recording: bars glide left every frame and the newest bar follows the voice at once. */
const RecWave = ({ m }: { m: Meter }) => {
  const c = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let raf = 0, color = '', w = 0, h = 0, g: CanvasRenderingContext2D | null = null, live = 0
    const size = () => {
      const el = c.current
      if (!el) return
      const dpr = devicePixelRatio || 1
      w = el.clientWidth; h = el.clientHeight
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr)
      g = el.getContext('2d'); g?.setTransform(dpr, 0, 0, dpr, 0, 0)
      color = getComputedStyle(el).color
    }
    size()
    const ro = new ResizeObserver(size)
    if (c.current) ro.observe(c.current)
    const bar = (x: number, v: number) => {
      const bh = Math.max(3, Math.min(1, v * 2.4) * h)
      g!.fillRect(x, (h - bh) / 2, 2.5, bh)
    }
    const draw = () => {
      if (g && w) {
        g.clearRect(0, 0, w, h)
        g.fillStyle = color
        // Live level, eased so the newest bar moves smoothly between samples.
        if (m.an && m.buf) live += (rms(m.an, m.buf) - live) * 0.5
        const shift = Math.min(1, (performance.now() - m.last) / 100) * 4
        const n = Math.ceil(w / 4) + 1
        const lv = m.levels.slice(-n)
        // The bar being formed slides in from the edge and takes the place of the next sample.
        for (let i = 0; i < lv.length; i++) bar(w + 1.5 - (lv.length - i) * 4 - shift, lv[i])
        bar(w + 1.5 - shift, live)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [m])
  return <canvas ref={c} className="rec-w" dir="ltr" aria-hidden="true" />
}

// Playback speed (1x, 1.5x, 2x) is shared and remembered.
let speed = Number(localStorage.getItem('nuronchat:rate')) || 1

/** Voice notes are small, so the whole file is fetched once it scrolls near and played from memory: no range
 *  requests, and the first tap plays at once (iPhone often stayed silent on the first try with a streamed file). */
const voiceBlobs = new Map<string, Promise<string>>()
// Download progress per file (0..1, -1 = size unknown), for the ring around the play button.
const voiceProg = new Map<string, Set<(x: number) => void>>()
const tellProg = (path: string, x: number) => voiceProg.get(path)?.forEach((f) => f(x))
const readAll = async (r: Response, path: string) => {
  const total = Number(r.headers.get('content-length')) || 0
  if (!r.body) return r.blob()
  const rd = r.body.getReader(), parts: Uint8Array[] = []
  let got = 0
  tellProg(path, total ? 0 : -1)
  for (;;) {
    const { done, value } = await rd.read()
    if (done) break
    parts.push(value); got += value.length
    if (total) tellProg(path, Math.min(1, got / total))
  }
  return new Blob(parts as BlobPart[], { type: r.headers.get('content-type') || '' })
}
const voiceBlob = (path: string) => {
  let p = voiceBlobs.get(path)
  if (!p) {
    p = mediaUrl(path).then((u) => fetch(u)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return readAll(r, path) }).then((b) => URL.createObjectURL(b))
    p.catch(() => voiceBlobs.delete(path))
    voiceBlobs.set(path, p)
    // Keep at most 25 notes in memory (iPhone drops a web app that holds too much while it is in the background).
    while (voiceBlobs.size > 25) {
      const [old, q] = voiceBlobs.entries().next().value!
      voiceBlobs.delete(old)
      q.then((u) => setTimeout(() => URL.revokeObjectURL(u), 60000), () => {})
    }
  } else { voiceBlobs.delete(path); voiceBlobs.set(path, p) }
  return p
}

/** Tell the server a voice note / round video from someone else was played (the sender's mic turns blue). */
const playedSent = new Set<string>()
const markPlayed = (m: Message, mine: boolean) => {
  if (mine || m.played_at || m.pending || playedSent.has(m.id)) return
  playedSent.add(m.id)
  sb.rpc('mark_played', { m: m.id }).then(({ error }) => { if (error) playedSent.delete(m.id) })
}
/** WhatsApp's mic: mine = grey until played, then blue; theirs = coloured until I play it. */
const Mic = ({ m, mine }: { m: Message; mine: boolean }) => (mine || !m.played_at) && !m.pending
  ? <span className={`vmic${m.played_at ? ' played' : mine ? '' : ' new'}`} aria-label={m.played_at ? 'played' : undefined}><Icon n="mic" size={13} /></span>
  : null

const Voice = ({ m, mine }: { m: Message; mine: boolean }) => {
  const [src, setSrc] = useState(m.localUrl || '')
  const box = useRef<HTMLDivElement>(null)
  const [prog, setProg] = useState(-1)
  const [fail, setFail] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (m.localUrl || !m.media_path) return
    const path = m.media_path
    let off = false
    const el = box.current
    const onProg = (x: number) => { if (!off) setProg(x) }
    const set = voiceProg.get(path) || new Set()
    set.add(onProg); voiceProg.set(path, set)
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return
      io.disconnect()
      setFail(false)
      voiceBlob(path).then((u) => { if (!off) setSrc(u) })
        .catch(() => mediaUrl(path).then((u) => { if (!off) setSrc(u) }).catch(() => { if (!off) setFail(true) }))
    }, { rootMargin: '600px 0px' })
    if (el) io.observe(el)
    return () => { off = true; io.disconnect(); set.delete(onProg) }
  }, [m.media_path, m.localUrl, retry])
  const a = useRef<HTMLAudioElement>(null)
  // A removed audio element can keep playing: stop it when the bubble goes (chat closed, message deleted).
  useEffect(() => { const el = a.current; return () => release(el) }, [src])
  const [on, setOn] = useState(false)
  const [pos, setPos] = useState(0)
  const [rate, setRate] = useState(speed)
  const dur = m.duration || 0
  const bars = useMemo(() => waveBars(m), [m.id, m.wave])
  const toggle = () => {
    const el = a.current
    if (!el) return
    if (!el.paused) return el.pause()
    claim(el)
    // A spot picked before the file had loaded: go there now.
    if (pos > 0 && Math.abs(el.currentTime - pos) > 0.3) try { el.currentTime = pos } catch { /* not yet */ }
    el.playbackRate = speed; setRate(speed)
    // A first play() can fail on iPhone (file not loaded yet, audio still in record mode): load and try once more.
    // If iPhone is not ready yet, wait until it can play and start then. No load(): it would drop the tap's
    // permission to play, and the second try would be blocked (that was the 'first tap silent' bug).
    el.play().catch(() => { if (isCurrent(el)) el.addEventListener('canplay', () => { if (isCurrent(el) && el.paused) el.play().catch(() => {}) }, { once: true }) })
  }
  const faster = () => {
    speed = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1
    try { localStorage.setItem('nuronchat:rate', String(speed)) } catch { /* storage off */ }
    setRate(speed)
    if (a.current) a.current.playbackRate = speed
  }
  // Drag along the waveform to move back or forward (like WhatsApp); a tap jumps to that spot.
  const [drag, setDrag] = useState(false)
  const seekTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = a.current
    const len = dur || (el && Number.isFinite(el.duration) ? el.duration : 0)
    if (!el || !len) return
    const r = e.currentTarget.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * len
    try { el.currentTime = t } catch { /* not loaded yet */ }
    setPos(t)
  }
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation() // not a long press on the bubble
    if (!a.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag(true); seekTo(e)
  }
  const move = (e: React.PointerEvent<HTMLDivElement>) => { if (drag) { e.stopPropagation(); seekTo(e) } }
  const up = (e: React.PointerEvent<HTMLDivElement>) => { if (drag) { e.stopPropagation(); setDrag(false) } }
  return (
    <div className="voice" ref={box}>
      {src ? <button className="vplay" onClick={toggle} aria-label={on ? 'pause' : 'play'}><Icon n={on ? 'pause' : 'play'} /></button>
        : fail ? <button className="vplay vload" onClick={() => setRetry((x) => x + 1)} aria-label={t('error')}><Icon n="dl" /></button>
        : (
          // Downloading: a ring like WhatsApp (fills with the progress; spins when the size is unknown).
          <span className={`vplay vload${prog < 0 ? ' busy' : ''}`} role="progressbar" aria-valuenow={prog < 0 ? undefined : Math.round(prog * 100)}>
            <svg viewBox="0 0 40 40" aria-hidden="true"><circle className="fg" cx="20" cy="20" r="18" pathLength={100} strokeDasharray={`${prog < 0 ? 28 : Math.max(4, prog * 100)} 100`} /></svg>
            <Icon n="dl" size={18} />
          </span>
        )}
      <div className={`vwave${drag ? ' drag' : ''}`} dir="ltr" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="slider" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(pos)}>
        {bars.map((b, i) => <i key={i} className={dur && (i + 0.5) / bars.length <= pos / dur ? 'on' : ''} style={{ height: `${Math.max(12, b * 100)}%` }} />)}
        {(on || pos > 0 || drag) && dur > 0 && <b className="vdot" style={{ left: `${Math.min(100, (pos / dur) * 100)}%` }} />}
      </div>
      <small>{fmtDur(on || pos ? pos : dur)}<Mic m={m} mine={mine} /></small>
      {(on || pos > 0) && <button className="vrate" onClick={faster} aria-label="speed">{rate}×</button>}
      {src && <audio ref={a} src={src} preload="auto" onPlay={() => { setOn(true); markPlayed(m, mine) }} onPause={() => setOn(false)}
        onError={() => { if (src.startsWith('blob:') && m.media_path && retry < 2) { voiceBlobs.delete(m.media_path); setSrc(''); setRetry((x) => x + 1) } }}
        onEnded={() => { setOn(false); setPos(0) }} onTimeUpdate={(e) => { if (!drag) setPos(e.currentTarget.currentTime) }}
        onLoadedMetadata={(e) => { const el = e.currentTarget; if (pos > 0 && Math.abs(el.currentTime - pos) > 0.3) el.currentTime = pos }} />}
    </div>
  )
}

/** A preview picture (a frame near the start, at most 640 px) and the length of a video file.
 *  iPhone Safari only paints a frame once data has loaded, so wait for loadeddata, then seek. */
const videoInfo = (f: Blob) => new Promise<{ thumb: Blob | null; dur: number }>((res) => {
  const v = document.createElement('video')
  const url = URL.createObjectURL(f)
  let done = false
  const end = (thumb: Blob | null) => {
    if (done) return
    done = true; v.pause(); v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url)
    res({ thumb, dur: Number.isFinite(dur) ? dur : 0 })
  }
  let dur = 0
  const grab = () => {
    if (!v.videoWidth) return
    const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight, 1))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k)
    try { c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height); c.toBlob((b) => end(b), 'image/jpeg', 0.8) } catch { end(null) }
  }
  v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'
  v.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:-10px;top:0'
  document.body.append(v)
  v.onloadedmetadata = () => { dur = v.duration }
  v.onloadeddata = () => {
    const at = Math.min(0.5, (v.duration || 1) / 3)
    if (v.currentTime >= at - 0.05) grab()
    else { v.onseeked = grab; v.currentTime = at }
  }
  v.onerror = () => end(null)
  setTimeout(() => (v.videoWidth ? grab() : end(null)), 6000)
  v.src = url
  v.load()
})

/** Video bubble. With no saved preview (older iPhone uploads), the video itself shows its first frame. */
const Video = ({ m, onPlay }: { m: Message; onPlay: (src: string) => void }) => {
  const [poster, setPoster] = useState(m.localThumb || '')
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (m.localThumb) return
    if (m.thumb) mediaUrl(m.thumb).then(setPoster).catch(() => {})
    else if (m.media_path) mediaUrl(m.media_path).then(setSrc).catch(() => {})
  }, [m.thumb, m.localThumb, m.media_path])
  const play = async () => { try { onPlay(m.localUrl || (await mediaUrl(m.media_path!))) } catch { toast(t('error')) } }
  return (
    <button className="img vid" onClick={play} aria-label={t('video')}>
      {poster ? <img src={poster} alt="" loading="lazy" />
        : src ? <video src={`${src}#t=0.1`} preload="metadata" muted playsInline tabIndex={-1} />
        : <span className="img-ph" />}
      <span className="vbig"><Icon n="play" size={28} /></span>
      {!!m.duration && <small className="vdur">{fmtDur(m.duration)}</small>}
    </button>
  )
}

/** Round video message: a circle that plays with sound on a tap (tap again to pause), with a ring for progress. */
const RoundVid = ({ m, mine }: { m: Message; mine: boolean }) => {
  const [poster, setPoster] = useState(m.localThumb || '')
  const [src, setSrc] = useState(m.localUrl || '')
  const box = useRef<HTMLButtonElement>(null)
  const v = useRef<HTMLVideoElement>(null)
  const [on, setOn] = useState(false)
  const [pos, setPos] = useState(0)
  useEffect(() => {
    if (!m.localThumb && m.thumb) mediaUrl(m.thumb).then(setPoster).catch(() => {})
    if (m.localUrl || !m.media_path) return
    const path = m.media_path
    let off = false
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return
      io.disconnect()
      mediaUrl(path).then((u) => { if (!off) setSrc(u) }).catch(() => {})
    }, { rootMargin: '600px 0px' })
    if (box.current) io.observe(box.current)
    return () => { off = true; io.disconnect() }
  }, [m.thumb, m.localThumb, m.media_path, m.localUrl])
  useEffect(() => { const el = v.current; return () => release(el) }, [src])
  const toggle = () => {
    const el = v.current
    if (!el) return
    if (!el.paused) return el.pause()
    claim(el)
    el.muted = false
    el.play().catch(() => { if (isCurrent(el)) el.addEventListener('canplay', () => { if (isCurrent(el) && el.paused) el.play().catch(() => {}) }, { once: true }) })
  }
  const dur = m.duration || 0
  const C = 2 * Math.PI * 48.5
  return (
    <button ref={box} className={`rvid${on ? ' on' : ''}`} onClick={toggle} disabled={!src} aria-label={t('roundVideo')}>
      {src && <video ref={v} src={src} poster={poster || undefined} playsInline preload="metadata"
        onPlay={() => { setOn(true); markPlayed(m, mine) }} onPause={() => setOn(false)} onEnded={(e) => { setOn(false); setPos(0); e.currentTarget.currentTime = 0 }}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)} />}
      {!src && poster && <img src={poster} alt="" />}
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" strokeDasharray={C} strokeDashoffset={C * (1 - (dur ? Math.min(1, pos / dur) : 0))} /></svg>
      {!on && <span className="vbig"><Icon n="play" size={26} /></span>}
      <small className="vdur">{fmtDur(on || pos ? pos : dur)}<Mic m={m} mine={mine} /></small>
    </button>
  )
}

/** A poll: tap an option to vote (again to take it back); one choice unless the poll allows several. */
const PollBox = ({ m, votes, me, names, onVote }: { m: Message; votes: Record<string, number[]>; me: string; names: (id: string) => string; onVote: (o: number) => void }) => {
  const p = m.poll!
  const counts = p.options.map((_, i) => Object.values(votes).filter((v) => v.includes(i)).length)
  const voters = Object.keys(votes).filter((u) => votes[u].length).length
  const mine = votes[me] || []
  const top = Math.max(1, ...counts)
  const [who, setWho] = useState(false)
  return (
    <div className="poll">
      <b dir="auto">{m.body}</b>
      <small className="muted">{t(p.multi ? 'pollMulti' : 'pollOne')}</small>
      {p.options.map((o, i) => (
        <button key={i} className={`popt${mine.includes(i) ? ' on' : ''}`} onClick={() => onVote(i)} aria-pressed={mine.includes(i)}>
          <span className="pchk">{mine.includes(i) && <Icon n="check" size={14} />}</span>
          <span className="pbody">
            <span className="prow"><span dir="auto">{o}</span><em>{counts[i]}</em></span>
            <span className="pbar"><i style={{ width: `${(counts[i] / top) * 100}%` }} /></span>
          </span>
        </button>
      ))}
      <button className="link pvotes" onClick={() => setWho((v) => !v)} disabled={!voters}>{t('votes', { n: voters })}</button>
      {who && (
        <ul className="pwho">
          {p.options.map((o, i) => counts[i] > 0 && (
            <li key={i}><b dir="auto">{o}</b> <span>{Object.keys(votes).filter((u) => votes[u].includes(i)).map(names).join('، ')}</span></li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A view-once photo: the receiver opens it once (the `once` function hands out a short link), then it is gone. */
const OnceBox = ({ m, mine, opened, onOpen }: { m: Message; mine: boolean; opened: boolean; onOpen: () => void }) => (
  <button className={`once${opened ? ' done' : ''}`} onClick={onOpen} disabled={mine || opened || m.pending}>
    <span className="once-i">1</span>
    <span>{t(opened ? 'opened' : 'photo')}</span>
  </button>
)

/** A shared location: a small OpenStreetMap picture with a pin; a tap opens it in maps. */
const Place = ({ body }: { body: string }) => {
  const [lat, lng] = body.split(',').map(Number)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const z = 15, n = 2 ** z, W = 260, H = 150
  const r = (lat * Math.PI) / 180
  const x = ((lng + 180) / 360) * n, y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n
  const tiles: { i: number; j: number }[] = []
  for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) tiles.push({ i, j })
  return (
    <a className="place" href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`} target="_blank" rel="noopener noreferrer" aria-label={t('openMap')}>
      <span className="place-map" style={{ width: W, height: H }}>
        {tiles.map(({ i, j }) => <img key={`${i}-${j}`} alt="" loading="lazy" src={`https://tile.openstreetmap.org/${z}/${((i % n) + n) % n}/${j}.png`}
          style={{ left: Math.round((i - x) * 256 + W / 2), top: Math.round((j - y) * 256 + H / 2) }} />)}
        <span className="place-pin"><Icon n="place" size={34} /></span>
        <small className="place-osm">© OpenStreetMap</small>
      </span>
      <span className="place-t"><Icon n="place" size={16} /> {t('location')}</span>
    </a>
  )
}

/** A text message of one to three emoji is shown as a big animated sticker, without a bubble. */
const STICKER = /^(?:(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u20E3|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200D\p{Extended_Pictographic})*\s*){1,3}$/u
const isSticker = (m: Message) => m.kind === 'text' && !m.deleted && !m.fwd && !m.reply_to && STICKER.test(m.body.trim())
const STICKERS = ['❤️', '😂', '😍', '🥰', '😘', '🤗', '😎', '🥳', '😭', '😢', '😡', '🤯', '😱', '🙏', '👍', '👏', '💪', '🔥', '🎉', '🎂', '🌹', '💐', '☕', '🍰', '😴', '🤔', '🙈', '😇', '🤝', '👋', '💯', '✨']

/** The best format this browser can record: Opus in WebM (Chrome, Firefox), else AAC in MP4 (Safari). */
// AAC in MP4 first (iPhone, Chrome with AAC): every browser plays it. Else WebM Opus (Chromium's MP4 would hold Opus).
const recMime = () => ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((x) => MediaRecorder.isTypeSupported?.(x)) || ''

const putVote = (all: Record<string, Record<string, number[]>>, msg: string, user: string, o: number, on: boolean) => {
  const cur = all[msg]?.[user] || []
  const next = on ? (cur.includes(o) ? cur : [...cur, o]) : cur.filter((x) => x !== o)
  return { ...all, [msg]: { ...(all[msg] || {}), [user]: next } }
}
/** New poll: a question, 2-12 options (a new empty row appears as you type), one or several answers. */
const PollDlg = ({ onSend, onClose }: { onSend: (q: string, p: Poll) => void; onClose: () => void }) => {
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const [multi, setMulti] = useState(false)
  const set = (i: number, v: string) => setOpts((o) => {
    const n = o.map((x, j) => (j === i ? v : x))
    const last = n.length - 1
    // Drop empty rows except the one being typed in, keep one empty row at the end (up to 12) and at least 2 rows.
    const f = n.filter((x, j) => x.trim() || j === i || j === last)
    if (f[f.length - 1].trim() && f.length < 12) f.push('')
    while (f.length < 2) f.push('')
    return f
  })
  const clean = opts.map((x) => x.trim()).filter(Boolean)
  const ok = q.trim() && clean.length >= 2 && new Set(clean).size === clean.length
  return (
    <div className="scrim" onClick={onClose}>
      <form className="dlg polldlg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (ok) onSend(q.trim().slice(0, 300), { options: clean.map((x) => x.slice(0, 100)), multi }) }}>
        <h3>{t('newPoll')}</h3>
        <label className="field"><span>{t('question')}</span><input id="pollq" dir="auto" value={q} maxLength={300} autoFocus onChange={(e) => setQ(e.target.value)} /></label>
        <span className="muted">{t('options')}</span>
        {opts.map((o, i) => <input key={i} className="popt-in" dir="auto" value={o} maxLength={100} placeholder={t('option', { n: i + 1 })} onChange={(e) => set(i, e.target.value)} />)}
        <button type="button" className="item" role="switch" aria-checked={multi} onClick={() => setMulti((v) => !v)}>
          <span className="mute-t">{t('pollMultiAllow')}</span><span className={`tgl${multi ? ' on' : ''}`} aria-hidden="true" />
        </button>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>{t('cancel')}</button>
          <button className="btn" disabled={!ok}>{t('send')}</button>
        </div>
      </form>
    </div>
  )
}
type Sched = { id: string; body: string; send_at: string; reply_to: string | null }
const pad2 = (n: number) => String(n).padStart(2, '0')
const localInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
const fmtWhen = (d: Date) => `${fmtDay(d)} ${fmtTime(d)}`

/** Write a message now, the server sends it at the chosen time. Quick picks plus any date and time. */
const SchedDlg = ({ text, onSave, onClose }: { text: string; onSave: (body: string, at: Date) => Promise<boolean>; onClose: () => void }) => {
  const [body, setBody] = useState(text)
  const [busy, setBusy] = useState(false)
  const now = new Date()
  const quick: { k: Key; at: Date }[] = []
  const h1 = new Date(now.getTime() + 3600_000); h1.setSeconds(0, 0)
  quick.push({ k: 'in1h', at: h1 })
  const tonight = new Date(now); tonight.setHours(21, 0, 0, 0)
  if (tonight.getTime() - now.getTime() > 30 * 60_000) quick.push({ k: 'tonight', at: tonight })
  const tmr = new Date(now); tmr.setDate(now.getDate() + 1); tmr.setHours(9, 0, 0, 0)
  quick.push({ k: 'tomorrow9', at: tmr })
  const [at, setAt] = useState<Date>(quick[0].at)
  const [custom, setCustom] = useState('')
  const ok = body.trim() && at.getTime() > Date.now() + 30_000
  const save = async () => {
    if (!ok || busy) return
    setBusy(true)
    if (!(await onSave(body.trim().slice(0, 4096), at))) setBusy(false)
  }
  return (
    <div className="scrim" onClick={onClose}>
      <form className="dlg scheddlg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); save() }}>
        <h3><Icon n="timer" /> {t('schedule')}</h3>
        <textarea dir="auto" rows={3} value={body} maxLength={4096} placeholder={t('message')} autoFocus={!text} onChange={(e) => setBody(e.target.value)} />
        <div className="langs">
          {quick.map((q) => (
            <button type="button" key={q.k} className={!custom && at.getTime() === q.at.getTime() ? 'on' : ''} onClick={() => { setCustom(''); setAt(q.at) }}>
              {t(q.k)}<small> · {fmtTime(q.at)}</small>
            </button>
          ))}
        </div>
        <label className="field"><span>{t('pickTime')}</span>
          <input type="datetime-local" dir="ltr" value={custom} min={localInput(new Date(Date.now() + 60_000))}
            onChange={(e) => { setCustom(e.target.value); const d = new Date(e.target.value); if (!isNaN(d.getTime())) setAt(d) }} />
        </label>
        <p className={`muted sched-at${at.getTime() <= Date.now() + 30_000 ? ' bad' : ''}`}>
          {at.getTime() <= Date.now() + 30_000 ? t('schedPast') : t('schedFor', { t: fmtWhen(at) })}
        </p>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>{t('cancel')}</button>
          <button className="btn" disabled={!ok || busy}>{t('schedule')}</button>
        </div>
      </form>
    </div>
  )
}

const setReact = (all: Record<string, Record<string, string>>, msg: string, user: string, emoji: string | null) => {
  const cur = { ...(all[msg] || {}) }
  if (emoji) cur[user] = emoji
  else delete cur[user]
  return { ...all, [msg]: cur }
}

/** Reaction counts under a message; tapping one adds or takes back mine. */
const Chips = ({ all, mine, onTap }: { all: Record<string, string>; mine?: string; onTap: (e: string) => void }) => {
  const counts = new Map<string, number>()
  for (const e of Object.values(all)) counts.set(e, (counts.get(e) || 0) + 1)
  if (!counts.size) return null
  return (
    <div className="chips">
      {[...counts].map(([e, n]) => <button key={e} className={mine === e ? 'on' : ''} onClick={() => onTap(e)}>{e}{n > 1 && <small>{n}</small>}</button>)}
    </div>
  )
}


export const Chat = ({ me, chat, chats, at, onOpen, onBack, onInfo }: { me: Profile; chat: ChatRow; chats: ChatRow[]; at?: string; onOpen: (id: string, at?: string) => void; onBack: () => void; onInfo: () => void }) => {
  useLang()
  const [msgs, setMsgs] = useState<Message[]>([])
  const msgsRef = useRef(msgs)
  msgsRef.current = msgs
  // Files I sent live in memory as blob links: let them go when the chat closes (the server copy is used next time).
  useEffect(() => () => {
    for (const x of msgsRef.current) {
      if (x.pending) continue
      if (x.localUrl?.startsWith('blob:')) URL.revokeObjectURL(x.localUrl)
      if (x.localThumb?.startsWith('blob:')) URL.revokeObjectURL(x.localThumb)
    }
  }, [chat.id])
  const [members, setMembers] = useState<Member[]>([])
  const [more, setMore] = useState(true)
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState(() => getDraft(chat.id))
  // Drafts: the text box of each chat is kept (not while editing a message) and comes back when the chat opens again.
  const draftOf = useRef(chat.id)
  useEffect(() => { if (draftOf.current !== chat.id) { draftOf.current = chat.id; setText(getDraft(chat.id)) } }, [chat.id])
  const [reply, setReply] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const wasEdit = useRef(false)
  useEffect(() => {
    if (editing) { wasEdit.current = true; return }
    if (wasEdit.current) { wasEdit.current = false; setText(getDraft(chat.id)); return } // edit done: the draft comes back
    if (draftOf.current === chat.id) saveDraft(chat.id, text)
  }, [text, editing])
  const [menu, setMenu] = useState<{ m: Message; node: HTMLElement } | null>(null)
  const [typers, setTypers] = useState<Record<string, number>>({})
  const [viewer, setViewer] = useState('')
  const [movie, setMovie] = useState('')
  const [person, setPerson] = useState<Profile | null>(null)
  const showPerson = (id: string | null) => { const p = byId.get(id || ''); if (p && p.id !== me.id) setPerson(p) }
  const [atBottom, setAtBottom] = useState(true)
  // Messages quoted by replies but not loaded yet, and a message we are scrolling back to.
  const [refs, setRefs] = useState<Map<string, Message>>(new Map())
  const [want, setWant] = useState<string | null>(null)
  // Reactions: message id -> person -> emoji.
  const [reacts, setReacts] = useState<Record<string, Record<string, string>>>({})
  // Poll votes: message -> person -> options; view-once photos that have been opened.
  const [votes, setVotes] = useState<Record<string, Record<string, number[]>>>({})
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const asked = useRef(new Set<string>())
  const [fwdMsg, setFwdMsg] = useState<Message | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const [ttl, setTtl] = useState<number | null>(null)
  // Search in this chat: matches newest first, `hit` is the one shown.
  const [search, setSearch] = useState<string | null>(null)
  const [hits, setHits] = useState<string[]>([])
  const [hit, setHit] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const chan = useRef<ReturnType<typeof sb.channel> | null>(null)
  const lastTyped = useRef(0)
  const stick = useRef(true)
  const prevHeight = useRef(0)
  const cleared = useRef('1970-01-01T00:00:00Z')
  const [rec, setRec] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const recRef = useRef<Rec | null>(null)

  const byId = useMemo(() => new Map(members.map((m) => [m.user_id, m.profiles])), [members])
  // @username -> person, for mentions in groups.
  const handles = useMemo(() => new Map(members.filter((m) => m.profiles.username).map((m) => [m.profiles.username!, m.user_id])), [members])
  const peer = chat.is_group ? null : members.find((m) => m.user_id !== me.id)
  const peerOnline = useOnline(peer?.user_id)
  const myRole = members.find((m) => m.user_id === me.id)?.role
  const role = myRole ?? chat.my_role
  const canPin = !chat.is_group || role === 'owner' || role === 'admin'
  // A channel: only the owner and admins post, everybody else reads (and can mute it).
  const canPost = !chat.channel || role === 'owner' || role === 'admin'
  const [chanMute, setChanMute] = useState<boolean | null>(null)
  const [chanSheet, setChanSheet] = useState(false)
  const chanMuted = chanMute ?? chat.muted
  const pin = async (id: string | null) => {
    setPinned(id)
    const { error } = await sb.rpc('pin_message', { c: chat.id, m: id })
    if (error) toast(t('error'))
  }
  const canDelete = (m: Message) => m.sender_id === me.id || (chat.is_group && (myRole === 'owner' || myRole === 'admin'))
  const iBlocked = useBlocked(chat.is_group ? null : chat.peer_id)
  const name = chatName(chat)

  // Load members and the latest page, then follow changes live.
  useEffect(() => {
    let live = true
    const cached = cachedMsgs(chat.id)
    setMsgs(cached || []); setPinned(null); setRefs(new Map()); setReacts({}); setVotes({}); setOpened({}); asked.current = new Set(); setWant(null); setMore(true); setLoading(true); setReply(null); setEditing(null); setTypers({}); stick.current = true
    const loadMembers = () => sb.from('chat_members').select('user_id, role, last_read_at, profiles(*)').eq('chat_id', chat.id)
      .then(({ data }) => { if (live && data) setMembers(data as unknown as Member[]) })
    loadMembers()
    sb.from('chats').select('pinned, ttl').eq('id', chat.id).single().then(({ data }) => { if (live) { setPinned(data?.pinned ?? null); setTtl(data?.ttl ?? null) } })
    // Messages from before I deleted the chat stay hidden. Both asked at once (not one after the other).
    Promise.all([
      sb.from('chat_members').select('cleared_at').eq('chat_id', chat.id).eq('user_id', me.id).maybeSingle(),
      sb.from('messages').select('*').eq('chat_id', chat.id).order('created_at', { ascending: false }).limit(PAGE),
    ]).then(async ([{ data: mine }, first]) => {
      cleared.current = mine?.cleared_at || '1970-01-01T00:00:00Z'
      let data = (first.data || []) as Message[]
      const full = data.length === PAGE
      data = data.filter((x) => x.created_at > cleared.current)
      // The page may have held cleared messages: fill it from after the cut.
      if (full && data.length < PAGE) {
        const r = await sb.from('messages').select('*').eq('chat_id', chat.id).gt('created_at', cleared.current).order('created_at', { ascending: false }).limit(PAGE)
        data = (r.data || []) as Message[]
      }
      if (!live) return
      const page = data.reverse()
      setMsgs((xs) => [...page, ...xs.filter((x) => (x.pending || x.failed) && !page.some((y) => y.id === x.id))])
      setMore(data.length === PAGE); setLoading(false)
    })
    const f = `chat_id=eq.${chat.id}`
    const ch = sb.channel(`chat:${chat.id}`, { config: { broadcast: { self: false } } })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: f }, ({ new: m }) => {
        setMsgs((xs) => (xs.some((x) => x.id === m.id) ? xs.map((x) => (x.id === m.id ? { ...(m as Message), localUrl: x.localUrl } : x)) : [...xs, m as Message]))
        setTypers((ty) => { const n = { ...ty }; delete n[(m as Message).sender_id || '']; return n })
        if ((m as Message).kind === 'system') loadMembers()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: f }, ({ new: m }) =>
        setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...(m as Message), localUrl: x.localUrl } : x))))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_members', filter: f }, ({ new: r }) =>
        setMembers((ms) => ms.map((x) => (x.user_id === r.user_id ? { ...x, last_read_at: r.last_read_at, role: r.role } : x))))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_members', filter: f }, (e) => { if (e.eventType !== 'UPDATE') loadMembers() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions', filter: f }, ({ new: r }) => {
        const x = r as { message_id: string; user_id: string; emoji: string | null }
        if (x.message_id) setReacts((all) => setReact(all, x.message_id, x.user_id, x.emoji))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes', filter: f }, (e) => {
        const x = (e.eventType === 'DELETE' ? e.old : e.new) as { message_id: string; user_id: string; option: number }
        if (x.message_id) setVotes((all) => putVote(all, x.message_id, x.user_id, x.option, e.eventType !== 'DELETE'))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'once_views' }, ({ new: r }) => setOpened((o) => ({ ...o, [(r as { message_id: string }).message_id]: true })))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chats', filter: `id=eq.${chat.id}` }, ({ new: r }) => { const x = r as { pinned: string | null; ttl: number | null }; setPinned(x.pinned); setTtl(x.ttl) })
      .on('broadcast', { event: 'typing' }, ({ payload }) => setTypers((ty) => ({ ...ty, [payload.id]: Date.now() })))
      .subscribe()
    chan.current = ch
    // Back from the background or the network: fetch what came in meanwhile (realtime may have been asleep).
    const catchUp = async () => {
      if (document.visibilityState !== 'visible') return
      const since = [...msgsRef.current].reverse().find((x) => !x.pending && !x.failed)?.created_at
      if (!since) return
      const { data } = await sb.from('messages').select('*').eq('chat_id', chat.id).gte('created_at', since).order('created_at').limit(200)
      if (!live || !data?.length) return
      setMsgs((xs) => {
        const got = new Map((data as Message[]).map((x) => [x.id, x]))
        const next = xs.map((x) => (got.has(x.id) ? { ...got.get(x.id)!, localUrl: x.localUrl, localThumb: x.localThumb } : x))
        const have = new Set(xs.map((x) => x.id))
        const add = (data as Message[]).filter((x) => !have.has(x.id))
        return add.length ? [...next, ...add].sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || a.created_at.localeCompare(b.created_at)) : next
      })
      loadMembers()
    }
    document.addEventListener('visibilitychange', catchUp)
    addEventListener('online', catchUp)
    return () => { live = false; sb.removeChannel(ch); chan.current = null; document.removeEventListener('visibilitychange', catchUp); removeEventListener('online', catchUp) }
  }, [chat.id, me.id])

  // Keep the latest messages on this device so the chat opens at once next time.
  useEffect(() => { if (!loading) cacheMsgs(chat.id, msgs) }, [msgs, loading, chat.id])

  // Forget typists after 5 s of silence.
  useEffect(() => {
    if (!Object.keys(typers).length) return
    const id = setInterval(() => setTypers((ty) => {
      const n = Object.fromEntries(Object.entries(ty).filter(([, at]) => Date.now() - at < 5000))
      return Object.keys(n).length === Object.keys(ty).length ? ty : n
    }), 1000)
    return () => clearInterval(id)
  }, [typers])

  // Mark as read while the chat is open and visible.
  const lastAt = msgs.length ? msgs[msgs.length - 1].created_at : ''
  useEffect(() => {
    if (!lastAt || msgs[msgs.length - 1].pending) return
    const mark = () => {
      if (document.visibilityState !== 'visible') return
      const now = new Date().toISOString()
      // My own marker always; the one others see (blue ticks) only with read receipts on, or in groups.
      sb.from('read_marks').upsert({ chat_id: chat.id, user_id: me.id, at: now }).then()
      sb.from('chat_members').update(chat.is_group || me.read_receipts !== false ? { last_read_at: now, marked_unread: false } : { marked_unread: false })
        .eq('chat_id', chat.id).eq('user_id', me.id).then()
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [lastAt, chat.id, me.id, me.read_receipts])

  // Scrolling: stay at the bottom for new messages; keep position when older ones load above.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (prevHeight.current) { el.scrollTop += el.scrollHeight - prevHeight.current; prevHeight.current = 0 }
    else if (stick.current) el.scrollTop = el.scrollHeight
  }, [msgs])
  // Photos, videos and fonts load after the first paint and make the list taller: keep following the bottom.
  useEffect(() => {
    const el = scroller.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (stick.current && !prevHeight.current) el.scrollTop = el.scrollHeight })
    ro.observe(el)
    for (const c of el.children) ro.observe(c)
    return () => ro.disconnect()
  }, [msgs])
  const onScroll = () => {
    const el = scroller.current!
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    stick.current = bottom; setAtBottom(bottom)
    if (el.scrollTop < 200 && more && !loading) older()
  }
  const older = async () => {
    if (!msgs.length || loading) return
    setLoading(true)
    const { data } = await sb.from('messages').select('*').eq('chat_id', chat.id).lt('created_at', msgs[0].created_at).gt('created_at', cleared.current)
      .order('created_at', { ascending: false }).limit(PAGE)
    prevHeight.current = scroller.current?.scrollHeight || 0
    setMsgs((xs) => [...((data || []).reverse() as Message[]), ...xs])
    setMore((data || []).length === PAGE); setLoading(false)
  }
  // Reactions of loaded messages, fetched once per message.
  useEffect(() => {
    const ids = msgs.filter((m) => !m.pending && m.kind !== 'system' && !asked.current.has(m.id)).map((m) => m.id)
    if (!ids.length) return
    ids.forEach((id) => asked.current.add(id))
    sb.from('reactions').select('message_id, user_id, emoji').in('message_id', ids).not('emoji', 'is', null).then(({ data }) => {
      if (data?.length) setReacts((all) => data.reduce((a, x) => setReact(a, x.message_id, x.user_id, x.emoji), all))
    })
    const polls = msgs.filter((m) => m.kind === 'poll' && ids.includes(m.id)).map((m) => m.id)
    if (polls.length) sb.from('poll_votes').select('message_id, user_id, option').in('message_id', polls).then(({ data }) => {
      if (data?.length) setVotes((all) => data.reduce((a, x) => putVote(a, x.message_id, x.user_id, x.option, true), all))
    })
    const once = msgs.filter((m) => m.view_once && ids.includes(m.id)).map((m) => m.id)
    if (once.length) sb.from('once_views').select('message_id').in('message_id', once).then(({ data }) => {
      if (data?.length) setOpened((o) => { const n = { ...o }; for (const x of data) n[x.message_id] = true; return n })
    })
  }, [msgs])
  const vote = async (m: Message, o: number) => {
    const had = (votes[m.id]?.[me.id] || []).includes(o)
    const drop = m.poll?.multi ? (had ? [o] : []) : votes[m.id]?.[me.id] || []
    setVotes((all) => { let a = all; for (const d of drop) a = putVote(a, m.id, me.id, d, false); return had ? a : putVote(a, m.id, me.id, o, true) })
    if (drop.length) await sb.from('poll_votes').delete().eq('message_id', m.id).eq('user_id', me.id).in('option', drop)
    if (!had) { const { error } = await sb.from('poll_votes').insert({ message_id: m.id, chat_id: chat.id, option: o }); if (error && error.code !== '23505') toast(t('error')) }
  }
  const openOnce = async (m: Message) => {
    const { data, error } = await sb.functions.invoke('once', { body: { id: m.id } })
    setOpened((o) => ({ ...o, [m.id]: true }))
    if (error || !data?.url) return toast(t('onceGone'))
    setOnceView(data.url as string)
  }
  const [onceView, setOnceView] = useState('')
  const react = async (m: Message, emoji: string) => {
    const next = reacts[m.id]?.[me.id] === emoji ? null : emoji
    setReacts((all) => setReact(all, m.id, me.id, next))
    const { error } = await sb.from('reactions').upsert({ message_id: m.id, user_id: me.id, chat_id: chat.id, emoji: next }, { onConflict: 'message_id,user_id' })
    if (error) toast(t('error'))
  }

  // Forward: copy the message (and its file, into the other chat's folder) as mine, labelled with the original sender.
  const forward = async (m: Message, to: string): Promise<boolean> => {
    const id = uuid()
    let media_path: string | null = null
    if (m.media_path) {
      media_path = `${to}/${id}.${m.media_path.split('.').pop()}`
      const { error } = await sb.storage.from('media').copy(m.media_path, media_path)
      if (error) return false
    }
    let thumb: string | null = null
    if (m.thumb) {
      thumb = `${to}/${id}.thumb.jpg`
      if ((await sb.storage.from('media').copy(m.thumb, thumb)).error) thumb = null
    }
    const fwd = m.fwd || (m.sender_id === me.id ? me.name : byId.get(m.sender_id || '')?.name) || null
    const { error } = await sb.from('messages').insert({
      id, chat_id: to, sender_id: me.id, kind: m.kind, body: m.body, media_path, media_name: m.media_name, media_size: m.media_size,
      duration: m.duration ?? null, fwd, thumb, poll: m.poll ?? null, link: m.link ?? null, wave: m.wave ?? null, round: !!m.round,
    })
    return !error
  }
  const [fwdTo, setFwdTo] = useState<Set<string>>(new Set())
  const [fwdQ, setFwdQ] = useState('')
  const [fwdBusy, setFwdBusy] = useState(false)
  const closeFwd = () => { setFwdMsg(null); setFwdTo(new Set()); setFwdQ('') }
  const sendFwd = async () => {
    if (!fwdMsg || !fwdTo.size) return
    setFwdBusy(true)
    const to = [...fwdTo]
    const ok = (await Promise.all(to.map((id) => forward(fwdMsg, id)))).every(Boolean)
    setFwdBusy(false); closeFwd()
    toast(t(ok ? 'forwarded' : 'error'))
    if (ok && to.length === 1 && to[0] !== chat.id) onOpen(to[0])
  }

  const toBottom = () => { stick.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }) }

  const typing = () => {
    if (Date.now() - lastTyped.current < 2500) return
    lastTyped.current = Date.now()
    chan.current?.send({ type: 'broadcast', event: 'typing', payload: { id: me.id } })
  }

  const insert = async (m: Message) => {
    stick.current = true
    setMsgs((xs) => [...xs, m])
    const { pending: _p, failed: _f, localUrl: _l, localThumb: _t, ...row } = m
    const { error } = await sb.from('messages').insert(row)
    setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, pending: false, failed: !!error } : x)))
  }
  const base = (): Message => ({
    id: uuid(), chat_id: chat.id, sender_id: me.id, kind: 'text', body: '', media_path: null, media_name: null, media_size: null,
    reply_to: reply?.id || null, edited_at: null, deleted: false, created_at: new Date().toISOString(), pending: true,
  })

  const send = async () => {
    const body = text.trim()
    if (!body) return
    if (editing) {
      setMsgs((xs) => xs.map((x) => (x.id === editing.id ? { ...x, body, edited_at: new Date().toISOString() } : x)))
      setEditing(null); setText('')
      const { error } = await sb.from('messages').update({ body }).eq('id', editing.id)
      if (error) toast(t('error'))
      return
    }
    const link = draft && body.includes(draft.url) ? draft : null
    setText(''); setReply(null); setDraft(null); setNoLink('')
    input.current?.focus()
    for (let i = 0; i < body.length; i += 4000) await insert({ ...base(), body: body.slice(i, i + 4000), link: i ? null : link })
  }

  const [tray, setTray] = useState(false)
  // Link preview while typing: the first address in the text; the × hides it for that address.
  const [draft, setDraft] = useState<LinkInfo | null>(null)
  const [noLink, setNoLink] = useState('')
  useEffect(() => {
    const url = editing ? '' : text.match(URL_RE)?.[0] || ''
    if (!url || url === noLink) { setDraft(null); return }
    if (draft?.url === url) return
    let on = true
    const id = setTimeout(() => getPreview(url).then((l) => { if (on) setDraft(l) }), 600)
    return () => { on = false; clearTimeout(id) }
  }, [text, noLink, editing])
  // @mentions: typing @ in a group lists the members.
  const [caret, setCaret] = useState(0)
  const mq = chat.is_group && !editing ? text.slice(0, caret).match(/(?:^|\s)@([a-z0-9_]*)$/i)?.[1] ?? null : null
  const sugg = mq === null ? [] : members.filter((x) => x.user_id !== me.id && x.profiles.username
    && (x.profiles.username.startsWith(mq.toLowerCase()) || x.profiles.name.toLowerCase().includes(mq.toLowerCase()))).slice(0, 6)
  const mention = (u: string) => {
    const before = text.slice(0, caret).replace(/@([a-z0-9_]*)$/i, `@${u} `)
    const next = before + text.slice(caret)
    setText(next); setCaret(before.length)
    requestAnimationFrame(() => { const el = input.current; if (el) { el.focus(); el.setSelectionRange(before.length, before.length) } })
  }
  const [att, setAtt] = useState(false)
  // Location: one reading from the phone's GPS, sent as "lat,lng".
  const sendLocation = () => {
    setAtt(false)
    if (!navigator.geolocation) return toast(t('locDenied'))
    navigator.geolocation.getCurrentPosition(
      (p) => { insert({ ...base(), kind: 'location', body: `${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}` }); setReply(null) },
      () => toast(t('locDenied')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 })
  }
  const [pollDlg, setPollDlg] = useState(false)
  // Scheduled messages of mine in this chat (the server sends them, see 0026).
  const [sched, setSched] = useState<Sched[]>([])
  const [schedDlg, setSchedDlg] = useState<string | null>(null)
  const [schedList, setSchedList] = useState(false)
  useEffect(() => {
    let live = true
    const load = () => sb.from('scheduled').select('id, body, send_at, reply_to').eq('chat_id', chat.id).order('send_at')
      .then(({ data }) => { if (live) setSched((data as Sched[]) || []) })
    load()
    const ch = sb.channel(`sched:${chat.id}:${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scheduled', filter: `sender_id=eq.${me.id}` }, load)
      .subscribe()
    const id = setInterval(load, 60_000)
    return () => { live = false; clearInterval(id); sb.removeChannel(ch) }
  }, [chat.id, me.id])
  useEffect(() => { if (!sched.length) setSchedList(false) }, [sched.length])
  const saveSched = async (body: string, at: Date) => {
    const { data, error } = await sb.from('scheduled').insert({ chat_id: chat.id, body, send_at: at.toISOString(), reply_to: reply?.id || null }).select('id, body, send_at, reply_to').single()
    if (error) { toast(t('error')); return false }
    setSched((s) => [...s.filter((x) => x.id !== data.id), data as Sched].sort((a, b) => a.send_at.localeCompare(b.send_at)))
    setSchedDlg(null); setReply(null)
    if (text.trim() === body || text.trim() === body.trim()) { setText(''); if (input.current) { input.current.value = ''; grow(input.current) } }
    toast(t('schedFor', { t: fmtWhen(at) }))
    return true
  }
  const unSched = async (s: Sched) => {
    setSched((xs) => xs.filter((x) => x.id !== s.id))
    const { data } = await sb.from('scheduled').delete().eq('id', s.id).select('id')
    return !!data?.length
  }
  const sendSchedNow = async (s: Sched) => {
    if (!(await unSched(s))) return
    await insert({ ...base(), body: s.body, reply_to: s.reply_to })
  }
  // Long press (or right click) on the send button opens 'schedule'.
  const sendHold = useRef<{ timer: number; fired: boolean }>({ timer: 0, fired: false })
  const sendPoll = (q: string, poll: Poll) => { setPollDlg(false); setReply(null); stick.current = true; insert({ ...base(), kind: 'poll', body: q, poll }) }
  const sendSticker = async (e: string) => {
    setTray(false); setReply(null)
    await insert({ ...base(), body: e })
  }

  // Photos go through a short preview with an HD switch (the last choice is remembered); other files go straight out.
  const [pend, setPend] = useState<{ files: File[]; urls: string[] } | null>(null)
  const [hd, setHd] = useState(() => localStorage.getItem('nuronchat:hd') === '1')
  const isPhoto = (f: File) => /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type)
  const attach = (list: FileList | null) => {
    const files = Array.from(list || [])
    if (!files.length) return
    if (files.some(isPhoto)) setPend({ files, urls: files.map((f) => (isPhoto(f) ? URL.createObjectURL(f) : '')) })
    else sendFiles(files, false)
  }
  const closePend = () => { pend?.urls.forEach((u) => u && URL.revokeObjectURL(u)); setPend(null) }
  const [once, setOnce] = useState(false)
  // Photo editor: which photo of the preview is open; the edited file takes its place.
  const [peIdx, setPeIdx] = useState<number | null>(null)
  const peDone = (f: File) => {
    const i = peIdx
    setPeIdx(null)
    if (i === null) return
    setPend((p) => {
      if (!p) return p
      if (p.urls[i]) URL.revokeObjectURL(p.urls[i])
      return { files: p.files.map((x, j) => (j === i ? f : x)), urls: p.urls.map((u, j) => (j === i ? URL.createObjectURL(f) : u)) }
    })
  }
  const sendPend = () => { if (!pend) return; const f = pend.files; closePend(); if (once && f.length === 1 && isPhoto(f[0])) sendOnce(f[0]); else sendFiles(f, hd); setOnce(false) }
  // A view-once photo goes to the private 'once' bucket, which nobody can read directly.
  const sendOnce = async (f: File) => {
    const blob = await (hd ? shrink(f, 4096, 0.92) : shrink(f, 1600)).catch(() => f)
    const id = uuid()
    const path = `${chat.id}/${id}.jpg`
    const m: Message = { ...base(), id, kind: 'image', view_once: true, media_path: path, media_name: f.name, media_size: blob.size }
    setReply(null); stick.current = true
    setMsgs((xs) => [...xs, m])
    const up = await sb.storage.from('once').upload(path, blob, { contentType: 'image/jpeg' })
    if (up.error) { setMsgs((xs) => xs.map((x) => (x.id === id ? { ...x, pending: false, failed: true } : x))); return }
    setMsgs((xs) => xs.filter((x) => x.id !== id))
    await insert(m)
  }
  const toggleHd = () => setHd((v) => { localStorage.setItem('nuronchat:hd', v ? '0' : '1'); return !v })

  const sendFiles = async (files: File[], big: boolean) => {
    let caption = text.trim()
    for (const f of files) {
      if (f.size > 50 * 1048576) { toast(t('tooBig')); continue }
      if (/^video\//.test(f.type)) { await sendVideo(f); continue }
      const isImg = /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(f.type)
      let blob: Blob = f
      if (isImg && f.type !== 'image/gif') blob = await (big ? shrink(f, 4096, 0.92) : shrink(f, 1600)).catch(() => f)
      const id = uuid()
      const ext = isImg && f.type !== 'image/gif' ? 'jpg' : (f.name.split('.').pop() || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 8)
      const path = `${chat.id}/${id}.${ext}`
      const m: Message = { ...base(), id, kind: isImg ? 'image' : 'file', body: isImg ? caption : f.name, media_path: path, media_name: f.name, media_size: blob.size, localUrl: URL.createObjectURL(blob) }
      if (isImg) { setText(''); caption = '' }
      setReply(null)
      stick.current = true
      setMsgs((xs) => [...xs, m])
      const up = await sb.storage.from('media').upload(path, blob, { contentType: isImg && f.type !== 'image/gif' ? 'image/jpeg' : f.type || 'application/octet-stream' })
      if (up.error) { setMsgs((xs) => xs.map((x) => (x.id === id ? { ...x, pending: false, failed: true } : x))); continue }
      setMsgs((xs) => xs.filter((x) => x.id !== id))
      await insert(m)
    }
  }

  const sendVideo = async (f: File) => {
    const id = uuid()
    const ext = (f.name.split('.').pop() || 'mp4').replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase()
    const path = `${chat.id}/${id}.${ext}`
    const { thumb, dur } = await videoInfo(f)
    const thumbPath = thumb ? `${chat.id}/${id}.thumb.jpg` : null
    const m: Message = {
      ...base(), id, kind: 'video', body: text.trim(), media_path: path, media_name: f.name, media_size: f.size,
      duration: dur > 0 ? Math.min(600, Math.round(dur * 10) / 10) : null, thumb: thumbPath,
      localUrl: URL.createObjectURL(f), localThumb: thumb ? URL.createObjectURL(thumb) : undefined,
    }
    setText(''); setReply(null)
    stick.current = true
    setMsgs((xs) => [...xs, m])
    const fail = () => setMsgs((xs) => xs.map((x) => (x.id === id ? { ...x, pending: false, failed: true } : x)))
    if (thumb && thumbPath && (await sb.storage.from('media').upload(thumbPath, thumb, { contentType: 'image/jpeg' })).error) return fail()
    if ((await sb.storage.from('media').upload(path, f, { contentType: f.type || 'video/mp4' })).error) return fail()
    setMsgs((xs) => xs.filter((x) => x.id !== id))
    await insert(m)
  }

  // Round video message: the recorder hands over the file, its length and a square picture.
  const [round, setRound] = useState(false)
  const sendRound = async (f: File, sec: number, thumb: Blob | null) => {
    const id = uuid()
    const path = `${chat.id}/${id}.${f.type.includes('mp4') ? 'mp4' : 'webm'}`
    const thumbPath = thumb ? `${chat.id}/${id}.thumb.jpg` : null
    const m: Message = {
      ...base(), id, kind: 'video', round: true, body: '', media_path: path, media_name: f.name, media_size: f.size,
      duration: Math.min(60, Math.round(sec * 10) / 10), thumb: thumbPath,
      localUrl: URL.createObjectURL(f), localThumb: thumb ? URL.createObjectURL(thumb) : undefined,
    }
    setReply(null)
    stick.current = true
    setMsgs((xs) => [...xs, m])
    const fail = () => setMsgs((xs) => xs.map((x) => (x.id === id ? { ...x, pending: false, failed: true } : x)))
    if (thumb && thumbPath && (await sb.storage.from('media').upload(thumbPath, thumb, { contentType: 'image/jpeg' })).error) return fail()
    if ((await sb.storage.from('media').upload(path, f, { contentType: f.type })).error) return fail()
    setMsgs((xs) => xs.filter((x) => x.id !== id))
    await insert(m)
  }

  // Voice: tap the mic to record, then send or throw away. Stops by itself at 5 minutes.
  const sendVoice = async (blob: Blob, sec: number, wave: string | null) => {
    if (sec < 0.7 || !blob.size) return
    const id = uuid()
    const type = blob.type.split(';')[0] || 'audio/webm'
    const path = `${chat.id}/${id}.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`
    const m: Message = { ...base(), id, kind: 'voice', body: '', media_path: path, media_name: null, media_size: blob.size, duration: Math.min(600, Math.round(sec * 10) / 10), wave, localUrl: URL.createObjectURL(blob) }
    setReply(null)
    stick.current = true
    setMsgs((xs) => [...xs, m])
    const up = await sb.storage.from('media').upload(path, blob, { contentType: type })
    if (up.error) { setMsgs((xs) => xs.map((x) => (x.id === id ? { ...x, pending: false, failed: true } : x))); return }
    setMsgs((xs) => xs.filter((x) => x.id !== id))
    await insert(m)
  }
  const startRec = async () => {
    if (recRef.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast(t('micDenied'))
    let stream: MediaStream
    audioMode('play-and-record')
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }) } catch { audioMode('auto'); return toast(t('micDenied')) }
    const mime = recMime()
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: mime.includes('mp4') ? 96000 : 64000 } : undefined)
    const r = { mr, chunks: [] as Blob[], stream, at: Date.now(), keep: false, levels: [] as number[], stopMeter: () => {}, last: performance.now() } as Rec
    // Loudness every 100 ms, for the live bars and the waveform sent with the note.
    try {
      const ac = new AudioContext()
      const an = ac.createAnalyser()
      an.fftSize = 1024
      ac.createMediaStreamSource(stream).connect(an)
      const buf = new Float32Array(an.fftSize)
      r.an = an; r.buf = buf
      const tick = setInterval(() => { r.levels.push(rms(an, buf)); r.last = performance.now() }, 100)
      r.stopMeter = () => { clearInterval(tick); ac.close().catch(() => {}) }
    } catch { /* no Web Audio: a made-up waveform is shown */ }
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data) }
    mr.onstop = () => {
      r.stopMeter()
      stream.getTracks().forEach((x) => x.stop())
      audioMode('auto')
      if (r.keep) sendVoice(new Blob(r.chunks, { type: mr.mimeType || mime || 'audio/webm' }), (Date.now() - r.at) / 1000, toWave(r.levels))
    }
    mr.start(250)
    recRef.current = r
    setRec(r.at); setNow(Date.now())
    if (holdCancel.current) { holdCancel.current = false; stopRec(false) }
  }
  const stopRec = (keep: boolean) => {
    const r = recRef.current
    if (!r) return
    r.keep = keep; recRef.current = null; setRec(null)
    if (r.mr.state !== 'inactive') r.mr.stop()
  }
  useEffect(() => {
    if (rec === null) return
    const id = setInterval(() => { setNow(Date.now()); if (Date.now() - rec > 300000) stopRec(true) }, 250)
    return () => clearInterval(id)
  }, [rec])
  // Leaving the chat throws an unfinished recording away.
  useEffect(() => () => stopRec(false), [chat.id])
  // Hold the mic to record: let go to send, slide up to lock (hands free), slide toward the start side to cancel.
  // A quick tap also starts a locked recording.
  const [holding, setHolding] = useState(false)
  const holdEl = useRef<HTMLDivElement>(null)
  const holdCancel = useRef(false)
  const micDown = (e: React.PointerEvent) => {
    if (e.button > 0 || recRef.current) return
    e.preventDefault()
    const x0 = e.clientX, y0 = e.clientY, t0 = Date.now()
    const sgn = document.documentElement.dir === 'rtl' ? -1 : 1
    let done = false
    holdCancel.current = false
    setHolding(true)
    navigator.vibrate?.(10)
    startRec()
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) * sgn, dy = ev.clientY - y0
      if (dy < -90) return finish('lock')
      if (dx < -120) return finish('cancel')
      const el = holdEl.current
      if (el) { el.style.setProperty('--dx', `${Math.min(0, dx)}px`); el.style.setProperty('--dy', `${Math.min(0, Math.max(dy, -90))}px`) }
    }
    const up = () => finish(Date.now() - t0 < 350 ? 'lock' : 'send')
    const cancel = () => finish('lock')
    const finish = (how: 'send' | 'lock' | 'cancel') => {
      if (done) return
      done = true
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel)
      setHolding(false)
      if (how === 'lock') navigator.vibrate?.(10)
      // Still asking for the microphone: a cancel waits for the recording to start, anything else keeps it locked.
      if (how === 'cancel') { if (recRef.current) stopRec(false); else holdCancel.current = true }
      else if (how === 'send' && recRef.current) stopRec(true)
    }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel)
  }

  // Try a failed message again; a photo, video or voice note is uploaded again first (an existing file is fine).
  const retry = async (m: Message) => {
    setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, pending: true, failed: false } : x)))
    const put = async (path: string | null | undefined, local: string | undefined, type?: string) => {
      if (!path || !local) return true
      const blob = await fetch(local).then((r) => r.blob()).catch(() => null)
      if (!blob) return false
      const { error } = await sb.storage.from('media').upload(path, blob, { contentType: type || blob.type || 'application/octet-stream' })
      return !error || /exist|duplicate/i.test(error.message)
    }
    const ok = (await put(m.thumb, m.localThumb, 'image/jpeg')) && (await put(m.media_path, m.localUrl, m.kind === 'image' && m.media_path?.endsWith('.jpg') ? 'image/jpeg' : undefined))
    if (!ok) { setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, pending: false, failed: true } : x))); return }
    setMsgs((xs) => xs.filter((x) => x.id !== m.id))
    await insert({ ...m, pending: true, failed: false })
  }
  const remove = async (m: Message) => {
    setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '' } : x)))
    if (m.view_once && m.media_path && m.sender_id === me.id) await sb.storage.from('once').remove([m.media_path])
    await sb.from('messages').update({ deleted: true }).eq('id', m.id)
  }
  const copy = async (m: Message) => { try { await navigator.clipboard.writeText(m.body); toast(t('copied')) } catch { /* blocked */ } }

  // Header subtitle.
  const typingNames = Object.keys(typers).filter((id) => id !== me.id)
  let sub: ReactNode = ''
  if (typingNames.length && !iBlocked) sub = <span className="acc">{chat.is_group ? t('isTyping', { n: byId.get(typingNames[0])?.name || '…' }) : t('typing')}</span>
  else if (chat.is_group) sub = members.length ? t(chat.channel ? 'subscribers' : 'members', { n: members.length }) : ''
  else if (peerOnline) sub = <span className="acc">{t('online')}</span>
  else if (peer && seenOk(peer.profiles)) sub = fmtSeen(new Date(peer.profiles.last_seen))

  // Messages that arrive while the chat is open slide in; the first page and older pages just appear.
  const known = useRef<{ ids: Set<string>; at: string } | null>(null)
  useEffect(() => { known.current = null }, [chat.id])
  useEffect(() => {
    if (loading) return
    const k = known.current || { ids: new Set<string>(), at: '' }
    for (const m of msgs) { k.ids.add(m.id); if (m.created_at > k.at) k.at = m.created_at }
    known.current = k
  }, [msgs, loading])
  // Once a message is new it stays so, or its animation would stop halfway when the server copy replaces it.
  const fresh = useRef(new Set<string>())
  useEffect(() => { fresh.current = new Set() }, [chat.id])
  const isNew = (m: Message) => {
    if (fresh.current.has(m.id)) return true
    if (!known.current || known.current.ids.has(m.id) || m.created_at < known.current.at) return false
    fresh.current.add(m.id)
    return true
  }
  // Disappearing messages leave the screen when their time is up (the server removes them soon after).
  const [clock, setClock] = useState(() => Date.now())
  const expiring = msgs.some((m) => m.expires_at)
  useEffect(() => { if (!expiring) return; const id = setInterval(() => setClock(Date.now()), 20000); return () => clearInterval(id) }, [expiring])
  const shown = expiring ? msgs.filter((m) => !m.expires_at || new Date(m.expires_at).getTime() > clock) : msgs
  const othersRead = (at: string) => (chat.is_group || me.read_receipts !== false) && members.some((m) => m.user_id !== me.id && m.last_read_at >= at)
  const find = (id: string | null) => (id ? msgs.find((x) => x.id === id) || refs.get(id) : undefined)
  // Fetch quoted messages that are older than what is loaded.
  useEffect(() => {
    const have = new Set(msgs.map((x) => x.id))
    const miss = [...new Set([...msgs.map((x) => x.reply_to), pinned].filter((id): id is string => !!id && !have.has(id) && !refs.has(id)))]
    if (!miss.length) return
    let live = true
    sb.from('messages').select('*').in('id', miss).then(({ data }) => {
      if (live && data) setRefs((r) => { const n = new Map(r); for (const x of data as Message[]) n.set(x.id, x); return n })
    })
    return () => { live = false }
  }, [msgs, refs, pinned])
  const who = (id: string | null) => (id === null ? t('deletedAccount') : id === me.id ? t('you') : nick(id) || byId.get(id)?.name || '…')
  const jump = (id: string) => {
    const el = document.getElementById(`m-${id}`)
    if (!el) { if (more) { setWant(id); older() } return }
    setWant(null)
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200)
  }

  // Opened from a search result: go to that message.
  useEffect(() => { if (at) setWant(at) }, [at])
  useEffect(() => {
    const s = (search || '').trim()
    if (s.length < 2) { setHits([]); return }
    const id = setTimeout(() => sb.rpc('search_messages', { q: s, c: chat.id }).then(({ data }) => {
      const ids = ((data as { id: string }[]) || []).map((x) => x.id)
      setHits(ids); setHit(0)
      if (ids[0]) jump(ids[0])
    }), 300)
    return () => clearTimeout(id)
  }, [search, chat.id])
  const go = (i: number) => { if (hits[i]) { setHit(i); jump(hits[i]) } }

  // Keep loading older pages until the quoted message is on screen.
  useEffect(() => { if (want && !loading) { if (document.getElementById(`m-${want}`)) jump(want); else if (more) older(); else setWant(null) } }, [msgs, want, loading])

  const grow = (el: HTMLTextAreaElement) => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 160) + 'px' }
  useEffect(() => { if (!text && input.current) input.current.style.height = '' }, [text])

  const openMenu = (m: Message, _x?: number, _y?: number) => {
    if (m.deleted || m.kind === 'system' || m.pending) return
    const node = document.querySelector<HTMLElement>(`#m-${CSS.escape(m.id)} .bub`)
    if (!node) return
    navigator.vibrate?.(12)
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    setMenu({ m, node })
  }
  const actionsFor = (m: Message): Action[] => [
    ...(canPost ? [{ icon: 'reply' as const, label: t('reply'), run: () => { setReply(m); setEditing(null); input.current?.focus() } }] : []),
    ...(m.view_once || m.kind === 'call' ? [] : [{ icon: 'fwd' as const, label: t('forward'), run: () => setFwdMsg(m) }]),
    ...(m.body && m.kind !== 'poll' && m.kind !== 'file' && m.kind !== 'call' && m.kind !== 'location' ? [{ icon: 'copy' as const, label: t('copy'), run: () => copy(m) }] : []),
    ...(canPin ? [{ icon: 'pin' as const, label: pinned === m.id ? t('unpin') : t('pin'), run: () => pin(pinned === m.id ? null : m.id) }] : []),
    ...(m.sender_id === me.id && m.kind === 'text' ? [{ icon: 'edit' as const, label: t('edit'), run: () => { setEditing(m); setReply(null); setText(m.body); input.current?.focus() } }] : []),
    ...(chat.is_group && m.sender_id === me.id ? [{ icon: 'info' as const, label: t('msgInfo'), run: () => setInfoMsg(m) }] : []),
    ...(canDelete(m) ? [{ icon: 'trash' as const, label: t('del'), danger: true, run: () => remove(m) }] : []),
  ]
  const press = useRef(0)
  const [infoMsg, setInfoMsg] = useState<Message | null>(null)
  // A group call going on in this group: a bar under the header lets people join.
  const [live, setLive] = useState<string | null>(null)
  useEffect(() => {
    if (!chat.is_group) return
    let on = true
    const look = () => openCall(chat.id).then((r) => { if (on) setLive(r?.id ?? null) })
    look()
    const ch = sb.channel(`gcalls-chat:${chat.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gcalls', filter: `chat_id=eq.${chat.id}` }, look)
      .subscribe()
    return () => { on = false; sb.removeChannel(ch) }
  }, [chat.id, chat.is_group])
  const gcall = useGCall()
  const groupCall = async (video: boolean) => {
    const err = await startGroupCall(chat.id, name, video)
    if (err) toast(t(err === 'denied' ? 'camDenied' : err === 'busy' ? 'inCall' : err === 'full' ? 'gcallFull' : 'callFailed'))
  }
  const call = async (video: boolean) => {
    if (chat.is_group) return groupCall(video)
    if (!chat.peer_id) return
    const err = await startCall(chat.id, { id: chat.peer_id, name, avatar: chat.peer_avatar }, video)
    if (err) toast(t(err === 'denied' ? 'camDenied' : err === 'busy' ? 'inCall' : 'callFailed'))
  }

  return (
    <section className="chatv">
      <Header onBack={onBack}>
        <button className="bar-who" onClick={onInfo}>
          <Avatar name={name} url={chat.is_group ? chat.avatar_url : chat.peer_avatar} id={chat.is_group ? chat.id : chat.peer_id} size={40} group={chat.is_group} />
          <span className="bar-t"><b className="ell">{ttl && <Icon n="timer" size={15} />}{name}</b><small className="ell">{sub}</small></span>
        </button>
        {((chat.is_group && !chat.channel) || (!iBlocked && chat.peer_id)) && <>
          <button className="icon" onClick={() => call(true)} aria-label={t('videoCall')}><Icon n="vid" /></button>
          <button className="icon" onClick={() => call(false)} aria-label={t('call')}><Icon n="phone" /></button>
        </>}
        <button className="icon" onClick={() => setSearch(search === null ? '' : null)} aria-label={t('searchChat')}><Icon n="search" /></button>
      </Header>
      {live && gcall?.id !== live && (
        <button className="gbar" onClick={() => groupCall(false)}>
          <span className="gdot" /><b>{t('gcallOngoing')}</b><span className="gjoin">{t('join')}</span>
        </button>
      )}
      {pinned && find(pinned) && !find(pinned)!.deleted && (
        <div className="pinbar">
          <button className="pin-t" onClick={() => jump(pinned)}>
            <Icon n="pin" size={18} />
            <span><b>{t('pinned')}</b><span className="ell" dir="auto">{snippet(find(pinned)!)}</span></span>
          </button>
          {canPin && <button className="icon" onClick={() => pin(null)} aria-label={t('unpin')}><Icon n="close" size={18} /></button>}
        </div>
      )}
      {search !== null && (
        <div className="insearch">
          <Icon n="search" size={18} />
          <input autoFocus type="search" value={search} placeholder={t('searchChat')} onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') go(hit + 1 < hits.length ? hit + 1 : 0); if (e.key === 'Escape') setSearch(null) }} />
          {search.trim().length >= 2 && <small className="muted" dir="ltr">{hits.length ? `${hit + 1}/${hits.length}` : '0'}</small>}
          <button className="icon" disabled={hit + 1 >= hits.length} onClick={() => go(hit + 1)} aria-label="↑"><Icon n="up" size={20} /></button>
          <button className="icon" disabled={hit <= 0} onClick={() => go(hit - 1)} aria-label="↓"><Icon n="down" size={20} /></button>
          <button className="icon" onClick={() => setSearch(null)} aria-label={t('cancel')}><Icon n="close" size={20} /></button>
        </div>
      )}

      <div className="msgs" ref={scroller} onScroll={onScroll}>
        {loading && <div className={`spin${msgs.length ? " top" : ""}`} />}
        {shown.map((m, i) => {
          const prev = shown[i - 1]
          const d = new Date(m.created_at)
          const newDay = !prev || new Date(prev.created_at).toDateString() !== d.toDateString()
          const day = newDay && <div className="day"><span>{fmtDay(d)}</span></div>
          if (m.kind === 'system') return (
            <Fragment key={m.id}>{day}<div className="day sys"><span>{sysLine(t(chat.channel && m.body === 'created' ? 'sysChanCreated' : sysKey(m.body), { n: who(m.sender_id), d: m.body.startsWith('ttl:') && m.body !== 'ttl:0' ? t(ttlKey(Number(m.body.slice(4)))) : '' }), m.sender_id === me.id)}</span></div></Fragment>
          )
          const mine = m.sender_id === me.id
          const first = newDay || !prev || prev.sender_id !== m.sender_id || prev.kind === 'system'
          const r = find(m.reply_to)
          return (
            <Fragment key={m.id}>
              {day}
              <div id={`m-${m.id}`} className={`msg${mine ? ' mine' : ''}${first ? ' first' : ''}${isNew(m) ? ' new' : ''}`}
                onContextMenu={(e) => { e.preventDefault(); openMenu(m, e.clientX, e.clientY) }}
                onPointerDown={(e) => { if (e.pointerType !== 'mouse') { const { clientX: x, clientY: y } = e; press.current = window.setTimeout(() => openMenu(m, x, y), 450) } }}
                onPointerUp={() => clearTimeout(press.current)} onPointerMove={() => clearTimeout(press.current)} onPointerCancel={() => clearTimeout(press.current)}>
                {chat.is_group && !chat.channel && !mine && (first ? <button className="avbtn" onClick={() => showPerson(m.sender_id)} aria-label={who(m.sender_id)}><Avatar name={who(m.sender_id)} url={byId.get(m.sender_id || '')?.avatar_url} id={m.sender_id} size={32} /></button> : <span className="av-sp" />)}
                <div className={`bub${(m.kind === 'image' || m.kind === 'video' || m.kind === 'location') && !m.deleted && !m.view_once ? (m.round ? ' pic round' : ' pic') : ''}${m.kind === 'poll' ? ' wide' : ''}${m.deleted ? ' gone' : ''}${isSticker(m) ? ` sticker n${[...m.body.trim().matchAll(/\p{Extended_Pictographic}/gu)].length}` : ''}`}>
                  {chat.is_group && !chat.channel && !mine && first && <b className="from" onClick={() => showPerson(m.sender_id)}>{who(m.sender_id)}</b>}
                  {m.fwd && !m.deleted && <small className="fwd"><Icon n="fwd" size={14} /> {t('fwdFrom', { n: m.fwd })}</small>}
                  {r && !m.deleted && (
                    <button className="quote" onClick={() => jump(r.id)}>
                      <b>{who(r.sender_id)}</b>
                      <span className="ell" dir="auto">{snippet(r)}</span>
                    </button>
                  )}
                  {m.deleted ? <i>{t('deleted')}</i> : (
                    <>
                      {m.link && <LinkCard l={m.link} />}
                      {m.view_once ? <OnceBox m={m} mine={mine} opened={!!opened[m.id]} onOpen={() => openOnce(m)} />
                        : (m.kind === 'image' || m.kind === 'file') && <Media m={m} onOpen={setViewer} />}
                      {m.kind === 'poll' && m.poll && <PollBox m={m} votes={votes[m.id] || {}} me={me.id} names={who} onVote={(o) => vote(m, o)} />}
                      {m.kind === 'voice' && <Voice m={m} mine={mine} />}
                      {m.kind === 'video' && (m.round ? <RoundVid m={m} mine={mine} /> : <Video m={m} onPlay={setMovie} />)}
                      {m.kind === 'location' && <Place body={m.body} />}
                      {m.kind === 'call' && (
                        <button className={`callmsg${m.body === 'ended' || m.body === 'group' ? '' : ' bad'}`} onClick={() => call(m.media_name === 'video')}>
                          <span className="ci"><Icon n={m.media_name === 'video' ? 'vid' : 'phone'} size={20} /></span>
                          <span><b>{callText(m.body, mine, m.media_name === 'video')}</b>{!!m.duration && <small>{fmtDur(m.duration)}</small>}</span>
                        </button>
                      )}
                      {m.kind !== 'file' && m.kind !== 'voice' && m.kind !== 'call' && m.kind !== 'location' && m.kind !== 'poll' && m.body && <p dir="auto">{search && search.trim().length >= 2 ? <Hi s={m.body} q={search} /> : <Linked s={m.body} users={handles} onUser={showPerson} />}</p>}
                    </>
                  )}
                  {!m.deleted && reacts[m.id] && <Chips mine={reacts[m.id][me.id]} all={reacts[m.id]} onTap={(e) => react(m, e)} />}
                  <span className="meta">
                    {m.edited_at && !m.deleted && <em>{t('edited')}</em>}
                    {fmtTime(d)}
                    {mine && !m.deleted && !m.failed && <Ticks read={othersRead(m.created_at)} pending={m.pending} />}
                    {m.failed && <button className="retry" onClick={() => retry(m)} aria-label="retry">!</button>}
                  </span>
                </div>
              </div>
            </Fragment>
          )
        })}
      </div>

      {!atBottom && <button className="down" onClick={toBottom} aria-label="↓"><Icon n="down" /></button>}

      <footer className="composer">
        {(reply || editing) && (
          <div className="ctx">
            <Icon n={editing ? 'edit' : 'reply'} size={18} />
            <div><b>{editing ? t('editing') : who(reply!.sender_id)}</b><span className="ell">{snippet((editing || reply)!)}</span></div>
            <button className="icon" onClick={() => { setReply(null); if (editing) { setEditing(null); setText('') } }} aria-label={t('cancel')}><Icon n="close" size={18} /></button>
          </div>
        )}
        {!canPost ? (
          <button className="chan-bar" onClick={() => setChanSheet(true)}>
            <Icon n={chanMuted ? 'bell' : 'bellOff'} size={20} /> {t(chanMuted ? 'unmute' : 'mute')}
          </button>
        ) : iBlocked ? (
          <div className="row blocked">
            <span className="muted">{t('youBlocked')}</span>
            <button className="btn ghost" onClick={() => chat.peer_id && setBlock(chat.peer_id, false).catch(() => toast(t('error')))}>{t('unblock')}</button>
          </div>
        ) : rec !== null ? (
          holding ? (
            <div className="row rec holding" ref={holdEl}>
              <span className="rec-dot" />
              <span className="rec-t" dir="ltr">{fmtDur((now - rec) / 1000)}</span>
              <span className="rec-hint"><span className="flip"><Icon n="back" size={16} /></span> {t('slideCancel')}</span>
              <span className="rec-lock" aria-hidden="true"><Icon n="lock" size={18} /><Icon n="up" size={14} /></span>
              <span className="rec-mic" aria-hidden="true"><Icon n="mic" /></span>
            </div>
          ) : (
            <div className="row rec">
              <button className="icon danger" onClick={() => stopRec(false)} aria-label={t('cancel')}><Icon n="trash" /></button>
              <span className="rec-dot" />
              <span className="rec-t" dir="ltr">{fmtDur((now - rec) / 1000)}</span>
              {recRef.current ? <RecWave m={recRef.current} /> : <span className="muted ell rec-l">{t('recording')}</span>}
              <button className="sendb on" onClick={() => stopRec(true)} aria-label="send"><Icon n="send" /></button>
            </div>
          )
        ) : (
        <>
        {sugg.length > 0 && (
          <div className="msugg" role="listbox">
            {sugg.map((x) => (
              <button key={x.user_id} className="person" onMouseDown={(e) => e.preventDefault()} onClick={() => mention(x.profiles.username!)}>
                <Avatar name={x.profiles.name} url={x.profiles.avatar_url} id={x.user_id} size={32} />
                <b className="ell">{x.profiles.name}</b><small className="muted" dir="ltr">@{x.profiles.username}</small>
              </button>
            ))}
          </div>
        )}
        {sched.length > 0 && !editing && (
          <button className="sched-bar" onClick={() => setSchedList(true)}>
            <Icon n="timer" size={18} /> <span className="ell">{t('schedN', { n: sched.length })} · {fmtWhen(new Date(sched[0].send_at))}</span>
          </button>
        )}
        {draft && !editing && text.includes(draft.url) && <LinkCard l={draft} onClose={() => { setNoLink(draft.url); setDraft(null) }} />}
        {att && !editing && (
          <div className="attach">
            <label className="item"><Icon n="file" /> {t('photoVideoFile')}
              <input type="file" multiple hidden onChange={(e) => { setAtt(false); attach(e.target.files); e.target.value = '' }} />
            </label>
            <button className="item" onClick={() => { setAtt(false); setRound(true) }}><Icon n="camera" /> {t('roundVideo')}</button>
            <button className="item" onClick={sendLocation}><Icon n="place" /> {t('sendLocation')}</button>
            <button className="item" onClick={() => { setAtt(false); setPollDlg(true) }}><Icon n="poll" /> {t('poll')}</button>
            <button className="item" onClick={() => { setAtt(false); setSchedDlg(text) }}><Icon n="timer" /> {t('schedule')}</button>
          </div>
        )}
        {tray && !editing && (
          <div className="tray" role="listbox" aria-label={t('stickers')}>
            {STICKERS.map((e) => <button key={e} onClick={() => sendSticker(e)} aria-label={e}>{e}</button>)}
          </div>
        )}
        <div className="row">
          {!editing && (
            <button className={`icon${att ? ' acc' : ''}`} onClick={() => { setAtt((v) => !v); setTray(false) }} aria-label={t('file')} aria-expanded={att}><Icon n="clip" /></button>
          )}
          {!editing && (
            <button className={`icon${tray ? ' acc' : ''}`} onClick={() => { setTray((v) => !v); setAtt(false) }} aria-label={t('stickers')} aria-expanded={tray}><Icon n="smile" /></button>
          )}
          <textarea id="composer" ref={input} rows={1} dir="auto" placeholder={t('message')} value={text}
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); grow(e.target); typing() }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); attach(e.clipboardData.files) } }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); send() } if (e.key === 'Escape') { setReply(null); setEditing(null) } }} />
          {text.trim() || editing ? (
            <button className={`sendb${text.trim() ? ' on' : ''}`} disabled={!text.trim()} aria-label={editing ? t('save') : 'send'}
              onClick={() => { if (sendHold.current.fired) { sendHold.current.fired = false; return } send() }}
              onPointerDown={() => { if (editing) return; sendHold.current.fired = false; clearTimeout(sendHold.current.timer); sendHold.current.timer = window.setTimeout(() => { sendHold.current.fired = true; navigator.vibrate?.(15); setSchedDlg(text) }, 450) }}
              onPointerUp={() => clearTimeout(sendHold.current.timer)} onPointerLeave={() => clearTimeout(sendHold.current.timer)}
              onContextMenu={(e) => { e.preventDefault(); clearTimeout(sendHold.current.timer); if (!editing) { sendHold.current.fired = false; setSchedDlg(text) } }}>
              <Icon n={editing ? 'check' : 'send'} />
            </button>
          ) : (
            <button className="sendb mic" onPointerDown={micDown} onClick={(e) => { if (e.detail === 0) startRec() }} onContextMenu={(e) => e.preventDefault()}
              aria-label={t('voice')} title={t('holdToRecord')}><Icon n="mic" /></button>
          )}
        </div>
        </>
        )}
      </footer>

      {round && <RoundRec onSend={sendRound} onClose={() => setRound(false)} />}
      {pend && (
        <div className="send-prev" role="dialog" aria-label={t('send')}>
          <div className="sp-top">
            <button className="icon" onClick={closePend} aria-label={t('cancel')}><Icon n="close" /></button>
            <button className={`hd${hd ? ' on' : ''}`} onClick={toggleHd} aria-pressed={hd}>
              <b>HD</b><span>{t(hd ? 'hdOn' : 'hdOff')}</span>
            </button>
            {pend.files.length === 1 && pend.urls[0] && (
              <button className="icon pe-open" onClick={() => setPeIdx(0)} aria-label={t('editPhoto')}><Icon n="edit" /></button>
            )}
            {pend.files.length === 1 && pend.urls[0] && (
              <button className={`once-t${once ? ' on' : ''}`} onClick={() => setOnce((v) => !v)} aria-pressed={once} aria-label={t('viewOnce')} title={t('viewOnce')}>1</button>
            )}
          </div>
          <div className={`sp-pics n${Math.min(pend.files.length, 3)}`}>
            {pend.files.map((f, i) => pend.urls[i]
              ? <button key={i} className="sp-img" onClick={() => setPeIdx(i)} aria-label={t('editPhoto')}><img src={pend.urls[i]} alt="" />{pend.files.length > 1 && <span className="sp-pen"><Icon n="edit" size={16} /></span>}</button>
              : <span key={i} className="sp-file"><Icon n="file" size={30} /><small>{f.name}</small></span>)}
          </div>
          <form className="sp-bot" onSubmit={(e) => { e.preventDefault(); sendPend() }}>
            <input dir="auto" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('caption')} />
            <button className="icon acc send" aria-label={t('send')}><Icon n="send" /></button>
          </form>
        </div>
      )}
      {pend && peIdx !== null && pend.files[peIdx] && <PhotoEdit file={pend.files[peIdx]} onDone={peDone} onClose={() => setPeIdx(null)} />}
      {menu && <MsgMenu node={menu.node} mine={reacts[menu.m.id]?.[me.id]} onReact={(e) => react(menu.m, e)} actions={actionsFor(menu.m)} onClose={() => setMenu(null)} />}

      {fwdMsg && (
        <div className="scrim" onClick={closeFwd}>
          <div className="dlg pick" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3>{t('forwardTo')}</h3>
            <input className="pick-q" type="search" placeholder={t('search')} value={fwdQ} onChange={(e) => setFwdQ(e.target.value)} />
            <div className="pick-l">
              {chats.filter((c) => chatName(c).toLowerCase().includes(fwdQ.trim().toLowerCase())).map((c) => {
                const on = fwdTo.has(c.id)
                return (
                  <button key={c.id} className={`person tap${on ? ' on' : ''}`} aria-pressed={on}
                    onClick={() => setFwdTo((s) => { const n = new Set(s); if (on) n.delete(c.id); else n.add(c.id); return n })}>
                    <Avatar name={chatName(c)} url={c.is_group ? c.avatar_url : c.peer_avatar} id={c.is_group ? c.id : c.peer_id} size={40} group={c.is_group} />
                    <b className="ell">{chatName(c)}</b>
                    <span className="tick">{on && <Icon n="check" size={16} />}</span>
                  </button>
                )
              })}
            </div>
            <div className="row end">
              <button className="btn ghost" onClick={closeFwd}>{t('cancel')}</button>
              <button className="btn" disabled={!fwdTo.size || fwdBusy} onClick={sendFwd}>{t('send')}{fwdTo.size > 1 ? ` (${fwdTo.size})` : ''}</button>
            </div>
          </div>
        </div>
      )}

      {infoMsg && (() => {
        const others = members.filter((x) => x.user_id !== me.id)
        const read = others.filter((x) => x.last_read_at >= infoMsg.created_at)
        const rest = others.filter((x) => x.last_read_at < infoMsg.created_at)
        const row = (x: Member) => (
          <div key={x.user_id} className="person"><Avatar name={x.profiles.name} url={x.profiles.avatar_url} id={x.user_id} size={36} /><b className="ell">{x.profiles.name}</b></div>
        )
        return (
          <div className="scrim" onClick={() => setInfoMsg(null)}>
            <div className="dlg pick minfo" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <h3>{t('msgInfo')}</h3>
              <p className="ell muted" dir="auto">{snippet(infoMsg)}</p>
              <h4 className="sec"><Ticks read /> {t('readBy')} ({read.length})</h4>
              {read.map(row)}
              {rest.length > 0 && <h4 className="sec">{t('notReadYet')} ({rest.length})</h4>}
              {rest.map(row)}
              <div className="row end"><button className="btn ghost" onClick={() => setInfoMsg(null)}>{t('cancel')}</button></div>
            </div>
          </div>
        )
      })()}
      {person && <ProfileSheet p={person} me={me} onClose={() => setPerson(null)} onOpen={(id) => onOpen(id)} />}

      {movie && (
        <div className="viewer" onClick={() => setMovie('')}>
          <video src={movie} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
          <button className="icon" aria-label={t('cancel')}><Icon n="close" /></button>
        </div>
      )}

      {onceView && (
        <div className="viewer once-v" onClick={() => setOnceView('')} onContextMenu={(e) => e.preventDefault()}>
          <img src={onceView} alt="" draggable={false} />
          <button className="icon" aria-label={t('cancel')}><Icon n="close" /></button>
        </div>
      )}
      {chanSheet && <MuteSheet chat={chat.id} uid={me.id} muted={chanMuted} onDone={(u) => setChanMute(u !== false)} onClose={() => setChanSheet(false)} />}
      {pollDlg && <PollDlg onSend={sendPoll} onClose={() => setPollDlg(false)} />}
      {schedDlg !== null && <SchedDlg text={schedDlg} onSave={saveSched} onClose={() => setSchedDlg(null)} />}
      {schedList && (
        <div className="scrim" onClick={() => setSchedList(false)}>
          <div className="dlg schedlist" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3><Icon n="timer" /> {t('scheduled')}</h3>
            {sched.map((s) => (
              <div key={s.id} className="sched-it">
                <div className="sched-b"><p dir="auto">{s.body}</p><small className="muted">{fmtWhen(new Date(s.send_at))}</small></div>
                <button className="icon" onClick={() => sendSchedNow(s)} aria-label={t('sendNow')} title={t('sendNow')}><Icon n="send" size={20} /></button>
                <button className="icon danger" onClick={() => unSched(s)} aria-label={t('del')} title={t('del')}><Icon n="trash" size={20} /></button>
              </div>
            ))}
            <div className="row end"><button className="btn ghost" onClick={() => setSchedList(false)}>{t('done')}</button></div>
          </div>
        </div>
      )}
      {viewer && (
        <div className="viewer" onClick={() => setViewer('')}>
          <img src={viewer} alt="" />
          <button className="icon" aria-label={t('cancel')}><Icon n="close" /></button>
        </div>
      )}
    </section>
  )
}

