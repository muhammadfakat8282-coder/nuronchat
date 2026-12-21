import { nick } from '../nicks'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fmtTime, t, useLang } from '../i18n'
import { handle, sb, shrink, type Profile } from '../sb'
import { Avatar, Header, Icon, toast } from '../ui'

// Statuses: text on a color, or a photo / video with a caption, seen by the people I share a chat with, for 24 hours.
type P = { id: string; name: string; avatar_url: string | null; username: string | null; phone: string | null }
export type St = { id: string; user_id: string; kind: 'text' | 'image' | 'video'; body: string; bg: string | null; media_path: string | null; duration: number | null; created_at: string; expires_at: string; profiles: P | null }
type Group = { user: P; items: St[] }
const COLORS = ['#0e7490', '#7c3aed', '#be123c', '#15803d', '#b45309', '#1d4ed8', '#374151']

// Signed links for status files, kept while the app is open.
const urls = new Map<string, Promise<string>>()
const statusUrl = (path: string) => {
  let p = urls.get(path)
  if (!p) {
    p = sb.storage.from('status').createSignedUrl(path, 3600).then(({ data, error }) => { if (error || !data) { urls.delete(path); throw error } return data.signedUrl })
    urls.set(path, p)
  }
  return p
}

/** All statuses I can see, and which of them I have seen; shared by the tab bar dot and the Status screen. */
export const useStatuses = (me: Profile) => {
  const [list, setList] = useState<St[] | null>(null)
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const load = useCallback(async () => {
    const [{ data }, { data: v }] = await Promise.all([
      sb.from('statuses').select('*, profiles!statuses_user_id_fkey(id, name, avatar_url, username, phone)').gt('expires_at', new Date().toISOString()).order('created_at'),
      sb.from('status_views').select('status_id').eq('viewer_id', me.id),
    ])
    setList((data as unknown as St[]) || [])
    setSeen(new Set((v || []).map((x) => x.status_id as string)))
  }, [me.id])
  useEffect(() => {
    load()
    const ch = sb.channel(`statuses:${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'statuses' }, () => load())
      .subscribe()
    // Statuses run out by themselves: look again every few minutes.
    const iv = setInterval(load, 5 * 60_000)
    return () => { sb.removeChannel(ch); clearInterval(iv) }
  }, [me.id, load])
  const markSeen = (id: string) => {
    if (seen.has(id)) return
    setSeen((s) => new Set(s).add(id))
    sb.from('status_views').insert({ status_id: id }).then()
  }
  const unseen = (list || []).some((s) => s.user_id !== me.id && !seen.has(s.id))
  return { list, seen, load, markSeen, unseen }
}
export type Statuses = ReturnType<typeof useStatuses>

const nameOf = (p: P | null) => (p ? nick(p.id) || p.name || handle(p) : '')

/** A ring around the avatar: colored while something is unseen. */
const Ring = ({ p, on, size = 52 }: { p: P; on: boolean; size?: number }) => (
  <span className={`sring${on ? ' on' : ''}`}><Avatar name={nameOf(p)} url={p.avatar_url} id={p.id} size={size} /></span>
)

export const Status = ({ me, st }: { me: Profile; st: Statuses }) => {
  useLang()
  const { list, seen } = st
  const mine = (list || []).filter((s) => s.user_id === me.id)
  const others: Group[] = []
  for (const s of list || []) {
    if (s.user_id === me.id || !s.profiles) continue
    let g = others.find((x) => x.user.id === s.user_id)
    if (!g) others.push((g = { user: s.profiles, items: [] }))
    g.items.push(s)
  }
  const last = (g: Group) => g.items[g.items.length - 1].created_at
  const fresh = others.filter((g) => g.items.some((s) => !seen.has(s.id))).sort((a, b) => last(b).localeCompare(last(a)))
  const old = others.filter((g) => !fresh.includes(g)).sort((a, b) => last(b).localeCompare(last(a)))
  const me_p: P = { id: me.id, name: me.name, avatar_url: me.avatar_url, username: me.username || null, phone: me.phone }

  const [view, setView] = useState<{ groups: Group[]; i: number } | null>(null)
  const [add, setAdd] = useState(false)
  const [text, setText] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const pick = useRef<HTMLInputElement>(null)

  const row = (g: Group, groups: Group[], i: number, on: boolean) => (
    <button key={g.user.id} className="chat srow" onClick={() => setView({ groups, i })}>
      <Ring p={g.user} on={on} />
      <div className="chat-m">
        <b className="ell">{nameOf(g.user)}</b>
        <span className="ell muted">{fmtTime(new Date(last(g)))}</span>
      </div>
    </button>
  )

  return (
    <section className="panel">
      <Header title={t('status')} right={<button className="icon" onClick={() => setText(true)} aria-label={t('statusText')}><Icon n="edit" /></button>} />
      <div className="rows">
        <div className="chat srow mine">
          <button className="cr-who" onClick={() => (mine.length ? setView({ groups: [{ user: me_p, items: mine }], i: 0 }) : setAdd(true))}>
            <span className="sme">
              {mine.length ? <Ring p={me_p} on={false} /> : <Avatar name={me.name} url={me.avatar_url} id={me.id} size={52} />}
              {!mine.length && <i className="splus"><Icon n="plus" size={14} /></i>}
            </span>
            <div className="chat-m">
              <b className="ell">{t('myStatus')}</b>
              <span className="ell muted">{mine.length ? fmtTime(new Date(mine[mine.length - 1].created_at)) : t('addStatus')}</span>
            </div>
          </button>
          {mine.length > 0 && <button className="icon acc" onClick={() => setAdd(true)} aria-label={t('addStatus')}><Icon n="plus" /></button>}
        </div>
        {list === null && [0, 1].map((i) => <div key={i} className="chat sk"><span className="av" /><div><i /><i /></div></div>)}
        {fresh.length > 0 && <h4 className="shead">{t('recentUpdates')}</h4>}
        {fresh.map((g, i) => row(g, fresh, i, true))}
        {old.length > 0 && <h4 className="shead">{t('viewedUpdates')}</h4>}
        {old.map((g, i) => row(g, old, i, false))}
        {list && !others.length && <p className="muted center spad">{t('statusEmpty')}</p>}
      </div>
      <input ref={pick} type="file" accept="image/*,video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f) }} />
      {add && (
        <div className="scrim" onClick={() => setAdd(false)}>
          <div className="dlg mutes" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="item" onClick={() => { setAdd(false); setText(true) }}><Icon n="edit" /> {t('statusText')}</button>
            <button className="item" onClick={() => { setAdd(false); pick.current?.click() }}><Icon n="camera" /> {t('statusMedia')}</button>
          </div>
        </div>
      )}
      {text && <TextNew onClose={() => setText(false)} onDone={() => { setText(false); st.load() }} />}
      {file && <MediaNew me={me} file={file} onClose={() => setFile(null)} onDone={() => { setFile(null); st.load() }} />}
      {view && <Viewer me={me} groups={view.groups} start={view.i} st={st} onClose={() => setView(null)} />}
    </section>
  )
}

const TextNew = ({ onClose, onDone }: { onClose: () => void; onDone: () => void }) => {
  const [body, setBody] = useState('')
  const [c, setC] = useState(0)
  const [busy, setBusy] = useState(false)
  const post = async () => {
    if (!body.trim()) return
    setBusy(true)
    const { error } = await sb.from('statuses').insert({ kind: 'text', body: body.trim().slice(0, 700), bg: COLORS[c] })
    setBusy(false)
    if (error) return toast(t('error'))
    onDone()
  }
  return (
    <div className="snew" style={{ background: COLORS[c] }} role="dialog" aria-label={t('statusText')}>
      <div className="snew-top">
        <button className="icon" onClick={onClose} aria-label={t('cancel')}><Icon n="close" /></button>
        <button className="icon scolor" onClick={() => setC((x) => (x + 1) % COLORS.length)} aria-label="color"><span /></button>
      </div>
      <textarea id="stext" dir="auto" autoFocus value={body} maxLength={700} placeholder={t('typeStatus')} onChange={(e) => setBody(e.target.value)} />
      <button className="icon acc send sgo" disabled={!body.trim() || busy} onClick={post} aria-label={t('send')}><Icon n="send" /></button>
    </div>
  )
}

const MediaNew = ({ me, file, onClose, onDone }: { me: Profile; file: File; onClose: () => void; onDone: () => void }) => {
  const video = file.type.startsWith('video/')
  const [src] = useState(() => URL.createObjectURL(file))
  useEffect(() => () => URL.revokeObjectURL(src), [src])
  const [cap, setCap] = useState('')
  const [busy, setBusy] = useState(false)
  const [dur, setDur] = useState(0)
  const post = async () => {
    if (file.size > 50 * 1048576) return toast(t('tooBig'))
    if (video && dur > 60.5) return toast(t('tooLong'))
    setBusy(true)
    const blob: Blob = video ? file : await shrink(file, 1600).catch(() => file)
    const ext = video ? (file.name.split('.').pop() || 'mp4').replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase() : 'jpg'
    const path = `${me.id}/${crypto.randomUUID()}.${ext}`
    const up = await sb.storage.from('status').upload(path, blob, { contentType: video ? file.type || 'video/mp4' : 'image/jpeg' })
    if (up.error) { setBusy(false); return toast(t('error')) }
    const { error } = await sb.from('statuses').insert({ kind: video ? 'video' : 'image', body: cap.trim().slice(0, 700), media_path: path, duration: video ? Math.min(60, Math.round(dur * 10) / 10) || null : null })
    setBusy(false)
    if (error) { sb.storage.from('status').remove([path]); return toast(t('error')) }
    onDone()
  }
  return (
    <div className="send-prev" role="dialog" aria-label={t('statusMedia')}>
      <div className="sp-top"><button className="icon" onClick={onClose} aria-label={t('cancel')}><Icon n="close" /></button></div>
      <div className="sp-pics n1">
        {video ? <video src={src} controls playsInline onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)} /> : <img src={src} alt="" />}
      </div>
      <form className="sp-bot" onSubmit={(e) => { e.preventDefault(); post() }}>
        <input dir="auto" value={cap} maxLength={700} onChange={(e) => setCap(e.target.value)} placeholder={t('caption')} />
        <button className="icon acc send" disabled={busy} aria-label={t('send')}><Icon n="send" /></button>
      </form>
    </div>
  )
}

type Viewer = { viewer_id: string; at: string; profiles: P | null }

/** Full screen, one status after another: tap the right side for the next, the left for the previous, hold to pause. */
const Viewer = ({ me, groups, start, st, onClose }: { me: Profile; groups: Group[]; start: number; st: Statuses; onClose: () => void }) => {
  const [gi, setGi] = useState(start)
  const g = groups[gi]
  const [ii, setIi] = useState(() => Math.max(0, g.items.findIndex((s) => !st.seen.has(s.id))))
  const s = g?.items[ii]
  const own = g?.user.id === me.id
  const [src, setSrc] = useState('')
  const [prog, setProg] = useState(0)
  const progRef = useRef(0)
  const [hold, setHold] = useState(false)
  const [who, setWho] = useState<Viewer[] | null>(null)
  const [list, setList] = useState(false)
  const vid = useRef<HTMLVideoElement>(null)

  const next = () => {
    if (ii < g.items.length - 1) setIi(ii + 1)
    else if (gi < groups.length - 1) { setGi(gi + 1); setIi(0) }
    else onClose()
  }
  // Tapping at the very end stays on the last status (only the clock, swipe down or × close it).
  const tapNext = () => { if (ii < g.items.length - 1 || gi < groups.length - 1) next() }
  const prev = () => {
    if (ii > 0) setIi(ii - 1)
    else if (gi > 0) { setGi(gi - 1); setIi(groups[gi - 1].items.length - 1) }
    else { setProg(0); progRef.current = 0 }
  }
  // A new status: its file, the seen mark, the viewer list for my own.
  useEffect(() => {
    if (!s) return
    setProg(0); progRef.current = 0; setSrc(''); setWho(null); setList(false)
    if (s.media_path) statusUrl(s.media_path).then(setSrc).catch(() => toast(t('error')))
    if (own) sb.from('status_views').select('viewer_id, at, profiles!status_views_viewer_id_fkey(id, name, avatar_url, username, phone)').eq('status_id', s.id).order('at', { ascending: false })
      .then(({ data }) => setWho((data as unknown as Viewer[]) || []))
    else st.markSeen(s.id)
  }, [s?.id])
  // The clock: 5 seconds for text and photos (once loaded), the video's own length for videos.
  const ready = s && (s.kind === 'text' || !!src)
  const paused = hold || list
  useEffect(() => {
    if (!s || !ready || paused) { vid.current?.pause(); return }
    if (s.kind === 'video') {
      const v = vid.current
      if (!v) return
      v.play().catch(() => {})
      const tick = () => { if (v.duration) setProg(v.currentTime / v.duration) }
      v.addEventListener('timeupdate', tick); v.addEventListener('ended', next)
      return () => { v.removeEventListener('timeupdate', tick); v.removeEventListener('ended', next) }
    }
    let raf = 0, last = performance.now(), p = progRef.current
    const step = (now: number) => {
      p += (now - last) / 5000; last = now
      if (p >= 1) { setProg(1); next(); return }
      setProg(p); progRef.current = p
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [s?.id, ready, paused])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev() }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const down = useRef({ at: 0, x: 0, y: 0 })
  const body = useRef<HTMLDivElement>(null)
  if (!s) return null
  const rtl = document.documentElement.dir === 'rtl'
  // Swipe up: who viewed (my own) · swipe down: close · quick tap: previous / next · hold: pause.
  const press = (e: React.PointerEvent) => { e.currentTarget.setPointerCapture?.(e.pointerId); down.current = { at: Date.now(), x: e.clientX, y: e.clientY }; setHold(true) }
  const drag = (e: React.PointerEvent) => {
    if (!down.current.at || !body.current) return
    const dy = e.clientY - down.current.y
    body.current.style.transform = dy > 0 ? `translateY(${dy * 0.6}px) scale(${1 - Math.min(dy, 300) / 1500})` : `translateY(${Math.max(dy, -120) * 0.25}px)`
  }
  const release = (e: React.PointerEvent) => {
    const d = down.current
    down.current = { at: 0, x: 0, y: 0 }
    setHold(false)
    if (body.current) body.current.style.transform = ''
    if (!d.at) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (dy < -50 && Math.abs(dy) > Math.abs(dx)) { if (own) setList(true); return }
    if (dy > 80 && Math.abs(dy) > Math.abs(dx)) { onClose(); return }
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { if ((dx < 0) !== rtl) tapNext(); else prev(); return }
    if (Date.now() - d.at > 300 || Math.hypot(dx, dy) > 12) return
    if (list) { setList(false); return }
    const left = e.clientX < window.innerWidth / 3
    if (left !== rtl) prev(); else tapNext()
  }
  const del = async () => {
    const { error } = await sb.from('statuses').delete().eq('id', s.id)
    if (error) return toast(t('error'))
    if (s.media_path) sb.storage.from('status').remove([s.media_path])
    st.load(); onClose()
  }

  return (
    <div className="sview" role="dialog" aria-modal="true" style={s.kind === 'text' ? { background: s.bg || COLORS[0] } : undefined}>
      <div className="sbars">{g.items.map((x, i) => <span key={x.id}><i style={{ width: `${(i < ii ? 1 : i === ii ? prog : 0) * 100}%` }} /></span>)}</div>
      <div className="stop">
        <Avatar name={nameOf(g.user)} url={g.user.avatar_url} id={g.user.id} size={36} />
        <div><b>{own ? t('myStatus') : nameOf(g.user)}</b><small>{fmtTime(new Date(s.created_at))}</small></div>
        {own && <button className="icon" onClick={del} aria-label={t('deleteStatus')}><Icon n="trash" /></button>}
        <button className="icon" onClick={onClose} aria-label={t('cancel')}><Icon n="close" /></button>
      </div>
      <div className="sbody" ref={body} onPointerDown={press} onPointerMove={drag} onPointerUp={release}
        onPointerCancel={() => { down.current = { at: 0, x: 0, y: 0 }; setHold(false); if (body.current) body.current.style.transform = '' }} onContextMenu={(e) => e.preventDefault()}>
        {s.kind === 'text' && <p className="stext" dir="auto">{s.body}</p>}
        {s.kind === 'image' && src && <img src={src} alt="" draggable={false} />}
        {s.kind === 'video' && src && <video ref={vid} src={src} playsInline />}
        {!ready && <div className="spin" />}
        {s.kind !== 'text' && s.body && <p className="scap" dir="auto">{s.body}</p>}
      </div>
      {own && (
        <button className="sseen" onClick={() => setList((v) => !v)}>
          <span className="sseen-up"><Icon n="up" size={18} /></span> {who === null ? '…' : t('viewers', { n: who.length })}
        </button>
      )}
      {own && list && <div className="swho-scrim" onClick={() => setList(false)} />}
      {own && list && (
        <div className="swho" onClick={(e) => e.stopPropagation()}>
          <button className="swho-h" onClick={() => setList(false)} aria-label={t('cancel')}><i /></button>
          <h4 className="swho-t"><Icon n="eye" size={18} /> {who === null ? '…' : t('viewers', { n: who.length })}</h4>
          {!who?.length && <p className="muted center">{t('noViewers')}</p>}
          {who?.map((v) => v.profiles && (
            <div key={v.viewer_id} className="chat">
              <Avatar name={nameOf(v.profiles)} url={v.profiles.avatar_url} id={v.viewer_id} size={40} />
              <div className="chat-m"><b className="ell">{nameOf(v.profiles)}</b><span className="muted">{fmtTime(new Date(v.at))}</span></div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
