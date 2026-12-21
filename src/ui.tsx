import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { t } from './i18n'
import { setMute, useOnline } from './sb'

const P = {
  back: 'M15 5l-7 7 7 7',
  send: 'M4 12l16-8-6 16-2.5-6.5z',
  clip: 'M20 11.5l-8.2 8.2a5 5 0 01-7-7l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4l7.8-7.8',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 13a7.5 7.5 0 000-2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 00-1.7-1L15 3.5h-4l-.4 2.5a7.5 7.5 0 00-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 000 2l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 001.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 001.7-1l2.4 1 2-3.4z',
  group: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M22 21a7 7 0 00-4.5-6.5',
  person: 'M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM4 21a8 8 0 0116 0',
  close: 'M6 6l12 12M18 6L6 18',
  reply: 'M10 8L4 13l6 5M4 13h10a6 6 0 016 6',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  file: 'M14 3H6v18h12V7zM14 3v4h4',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4',
  bellOff: 'M6 16V11a6 6 0 0110-4.5M18 11v5l2 2H8M10 21h4M3 3l18 18',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  smile: 'M12 21a9 9 0 100-18 9 9 0 000 18zM8.5 14a4.5 4.5 0 007 0M9 9.5h.01M15 9.5h.01',
  moon: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  down: 'M6 9l6 6 6-6',
  dl: 'M12 5v13M6 12l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  pin: 'M9 4h6l-1 5 4 4H6l4-4zM12 13v7',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  fwd: 'M14 6l6 6-6 6M20 12H10a6 6 0 00-6 6',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5.5 11.5a6.5 6.5 0 0013 0M12 18v3',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5v14M15.5 5v14',
  chat: 'M4 18.5V7a3 3 0 013-3h10a3 3 0 013 3v7a3 3 0 01-3 3H8l-4 3.5zM8.5 9.5h7M8.5 13h4.5',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  vid: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5',
  vidOff: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5M3 3l18 18',
  micOff: 'M9 9v3a3 3 0 005 2.2M15 9.5V6a3 3 0 00-5.7-1.3M5.5 11.5a6.5 6.5 0 0010.6 5M18.5 11.5a6.5 6.5 0 01-.6 2.7M12 18v3M3 3l18 18',
  flip: 'M4 9a8 8 0 0114-3l2 2M20 4v4h-4M20 15a8 8 0 01-14 3l-2-2M4 20v-4h4',
  place: 'M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12zM12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  lock: 'M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 017 0V11',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  timer: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l2.5 2.5M9.5 2.5h5',
  status: 'M12 3a9 9 0 016.4 2.6M20.6 9.3a9 9 0 01-1.7 8.6M15 20.5a9 9 0 01-8.6-1.2M3.6 15A9 9 0 015.4 6M12 8.5v7M8.5 12h7',
  more: 'M3.6 12a1.8 1.8 0 103.6 0 1.8 1.8 0 10-3.6 0M10.2 12a1.8 1.8 0 103.6 0 1.8 1.8 0 10-3.6 0M16.8 12a1.8 1.8 0 103.6 0 1.8 1.8 0 10-3.6 0',
  poll: 'M5 20V10M12 20V4M19 20v-7',
  faceid: 'M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2M9 9.5v1.5M15 9.5v1.5M12 9.5v3.5h-1M9.5 16a4 4 0 005 0',
  megaphone: 'M4 10v4h3l6 4V6L7 10zM16.5 9a4 4 0 010 6M19 6.5a7.5 7.5 0 010 11',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 14.8a2.8 2.8 0 100-5.6 2.8 2.8 0 000 5.6z',
  heart: 'M12 20s-7.5-4.6-9-9.2C2 7.6 4 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8C20 4.5 22 7.6 21 10.8 19.5 15.4 12 20 12 20z',
  crop: 'M6 2v16h16M2 6h16v16',
  brush: 'M14.5 4.5l5 5L10 19H5v-5zM12.5 6.5l5 5',
  text: 'M5 7V4h14v3M12 4v16M9 20h6',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11',
  rotate: 'M20 12a8 8 0 11-2.3-5.7M20 4v5h-5',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v6M12 7.5h.01',
}
/** Where people can write to the Nuronchat team. */
export const CONTACT = 'nuronix@my.com'

export type IconName = keyof typeof P

export const Icon = ({ n, size = 22 }: { n: IconName; size?: number }) => (
  <svg className={`ic ic-${n}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={P[n]} />
  </svg>
)

/** Sent / read ticks. */
export const Ticks = ({ read, pending }: { read: boolean; pending?: boolean }) => (
  <svg className={`ticks${read ? ' read' : ''}`} width="18" height="12" viewBox="0 0 18 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-label={pending ? '…' : read ? 'read' : 'sent'}>
    {pending ? <circle cx="9" cy="6" r="4.2" /> : <path d="M1 6.5l3.5 3.5L11 2" />}
    {read && !pending && <path d="M7.5 10L16 2" />}
  </svg>
)

const hues = [199, 168, 32, 280, 340, 220, 12, 140]
const hue = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return hues[Math.abs(h) % hues.length] }
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('').toUpperCase() || '#'

export const Avatar = ({ name, url, id, size = 48, group, showOnline }: { name: string; url?: string | null; id?: string | null; size?: number; group?: boolean; showOnline?: boolean }) => {
  const on = useOnline(showOnline ? id : null)
  const [bad, setBad] = useState(false)
  return (
    <span className="av" style={{ width: size, height: size, fontSize: size * 0.38, ['--h' as string]: hue(id || name) }}>
      {url && !bad ? <img src={url} alt="" onError={() => setBad(true)} /> : group && !name ? <Icon n="group" size={size * 0.5} /> : initials(name)}
      {on && <i className="dot" />}
    </span>
  )
}

export const Header = ({ title, sub, onBack, right, children }: { title?: ReactNode; sub?: ReactNode; onBack?: () => void; right?: ReactNode; children?: ReactNode }) => (
  <header className="bar">
    {onBack && <button className="icon flip" onClick={onBack} aria-label={t('back')}><Icon n="back" /></button>}
    {children ?? (
      <div className="bar-t">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </div>
    )}
    {right}
  </header>
)

/** In-app confirm dialog (native confirm() is blocked in some web views). */
export const Confirm = ({ text, ok, onOk, onClose }: { text: string; ok: string; onOk: () => void; onClose: () => void }) => (
  <div className="scrim" onClick={onClose}>
    <div className="dlg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
      <p>{text}</p>
      <div className="row end">
        <button className="btn ghost" onClick={onClose}>{t('cancel')}</button>
        <button className="btn danger" onClick={() => { onOk(); onClose() }}>{ok}</button>
      </div>
    </div>
  </div>
)

/** Mute a chat: for 8 hours, a week or always; or switch the sound back on. `done` gets the new state. */
export const MuteSheet = ({ chat, uid, muted, onDone, onClose }: { chat: string; uid: string; muted: boolean; onDone?: (until: Date | null | false) => void; onClose: () => void }) => {
  const go = async (until: Date | null | false) => {
    onClose()
    try { await setMute(chat, uid, until); onDone?.(until) } catch { toast(t('error')) }
  }
  const later = (h: number) => new Date(Date.now() + h * 3600e3)
  return (
    <div className="scrim" onClick={onClose}>
      <div className="dlg mutes" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {muted ? (
          <button className="item" onClick={() => go(false)}><Icon n="bell" /> {t('unmute')}</button>
        ) : (<>
          <h3>{t('muteFor')}</h3>
          <button className="item" onClick={() => go(later(8))}><Icon n="bellOff" /> {t('mute8h')}</button>
          <button className="item" onClick={() => go(later(24 * 7))}><Icon n="bellOff" /> {t('mute1w')}</button>
          <button className="item" onClick={() => go(null)}><Icon n="bellOff" /> {t('muteAlways')}</button>
        </>)}
        <div className="row end"><button className="btn ghost" onClick={onClose}>{t('cancel')}</button></div>
      </div>
    </div>
  )
}

let toastSet: ((s: string) => void) | null = null
export const toast = (s: string) => toastSet?.(s)
export const Toasts = () => {
  const [msg, setMsg] = useState('')
  useEffect(() => { toastSet = setMsg; return () => { toastSet = null } }, [])
  useEffect(() => { if (msg) { const id = setTimeout(() => setMsg(''), 2600); return () => clearTimeout(id) } }, [msg])
  return msg ? <div className="toast" role="status">{msg}</div> : null
}

export const Logo = ({ size = 56 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
    <defs>
      <radialGradient id="nl-bg" cx=".5" cy=".42" r=".75"><stop offset="0" stopColor="#16243F" /><stop offset=".6" stopColor="#0B1220" /><stop offset="1" stopColor="#070B15" /></radialGradient>
      <linearGradient id="nl-bub" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7DF0FF" /><stop offset=".45" stopColor="#22D3EE" /><stop offset="1" stopColor="#0EA5E9" /></linearGradient>
      <radialGradient id="nl-dot" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#FFE6A3" /><stop offset="1" stopColor="#F5A623" /></radialGradient>
      <filter id="nl-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="22" /></filter>
      <filter id="nl-glow2" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="14" /></filter>
    </defs>
    <rect width="512" height="512" rx="115" fill="url(#nl-bg)" />
    <path d="M112 352V176a48 48 0 0148-48h192a48 48 0 0148 48v112a48 48 0 01-48 48H192l-80 64z" fill="#22D3EE" opacity=".55" filter="url(#nl-glow)" />
    <path d="M112 352V176a48 48 0 0148-48h192a48 48 0 0148 48v112a48 48 0 01-48 48H192l-80 64z" fill="url(#nl-bub)" />
    <path d="M117 240V176a43 43 0 0143-43h130" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="6" strokeLinecap="round" />
    <path d="M184 280V184l112 96V184" fill="none" stroke="#06202A" strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="376" cy="136" r="40" fill="#F5B83D" opacity=".7" filter="url(#nl-glow2)" />
    <circle cx="376" cy="136" r="40" fill="url(#nl-dot)" />
  </svg>
)

export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`)

/** Text with every match of `q` marked (case-insensitive). */
export const Hi = ({ s, q }: { s: string; q: string }) => {
  const n = q.trim().toLowerCase()
  if (!n) return <>{s}</>
  const out: ReactNode[] = []
  const low = s.toLowerCase()
  let i = 0
  for (let j = low.indexOf(n); j >= 0; j = low.indexOf(n, i)) {
    out.push(s.slice(i, j), <mark key={j}>{s.slice(j, j + n.length)}</mark>)
    i = j + n.length
  }
  out.push(s.slice(i))
  return <>{out}</>
}

/** A short piece of `s` around the first match, so the match is visible in one line. */
export const around = (s: string, q: string) => {
  const j = s.toLowerCase().indexOf(q.trim().toLowerCase())
  return j > 24 ? '…' + s.slice(j - 18) : s
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Rows that change place glide there (FLIP): each child with data-k is measured before and after a render.
 *  A row that rises (a chat pinned or a new message) lifts a little on its way; new rows fade in. */
export const useFlip = (box: RefObject<HTMLElement | null>, key: unknown, scene: unknown = '') => {
  const last = useRef(new Map<string, number>())
  const was = useRef(scene)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const now = new Map<string, number>()
    const kids = el.querySelectorAll<HTMLElement>(':scope > [data-k]')
    // A new scene (another list, a search) appears as it is, without gliding.
    const first = last.current.size === 0 || was.current !== scene
    was.current = scene
    kids.forEach((k) => now.set(k.dataset.k!, k.offsetTop))
    if (!first && !calm()) {
      kids.forEach((k) => {
        const was = last.current.get(k.dataset.k!)
        const top = now.get(k.dataset.k!)!
        if (was === undefined) {
          k.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' })
          return
        }
        const dy = was - top
        if (Math.abs(dy) < 2) return
        const up = dy > 0 && dy > k.offsetHeight
        k.animate(up
          ? [{ transform: `translateY(${dy}px)`, zIndex: 2, boxShadow: '0 0 0 transparent' },
             { transform: `translateY(${dy * 0.45}px) scale(1.03)`, zIndex: 2, boxShadow: '0 10px 28px #0002', offset: 0.45 },
             { transform: 'none', zIndex: 2, boxShadow: '0 0 0 transparent' }]
          : [{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
        { duration: up ? 520 : 420, easing: 'cubic-bezier(.2,.8,.2,1)' })
      })
    }
    last.current = now
  }, [key])
}

export type SwipeAct = { k: string; label: string; icon: IconName; color: string; run: () => void }
const SW = 76
/** A list row that slides sideways (touch or mouse) to show actions behind it, like iOS mail and WhatsApp:
 *  `end` actions sit on the inline-end side, `start` on the other; a long pull runs the outermost one. */
export const SwipeRow = ({ k, start, end, open, onOpen, onTap, onLong, className, children }: {
  k: string; start: SwipeAct[]; end: SwipeAct[]; open: 'start' | 'end' | null; onOpen: (side: 'start' | 'end' | null) => void
  onTap: () => void; onLong: () => void; className: string; children: ReactNode
}) => {
  const box = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLButtonElement>(null)
  const s = useRef({ x0: 0, y0: 0, base: 0, x: 0, mode: '' as '' | 'h' | 'v', long: 0, eat: false })
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
  const e = rtl ? 1 : -1 // the sign of x that uncovers the end side
  const endW = end.length * SW, startW = start.length * SW
  const pos = open === 'end' ? e * endW : open === 'start' ? -e * startW : 0
  const paint = (x: number, anim: boolean) => {
    const r = row.current, b = box.current
    if (!r || !b) return
    s.current.x = x
    const tr = anim ? 'transform .42s var(--slide)' : 'none'
    r.style.transition = tr
    r.style.transform = x ? `translateX(${x}px)` : ''
    b.style.setProperty('--se', `${Math.max(0, x * e)}px`)
    b.style.setProperty('--ss', `${Math.max(0, -x * e)}px`)
    b.dataset.anim = anim ? '1' : ''
  }
  useLayoutEffect(() => { if (s.current.mode !== 'h') paint(pos, true) }, [pos])
  const down = (ev: React.PointerEvent) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return
    Object.assign(s.current, { x0: ev.clientX, y0: ev.clientY, base: s.current.x, mode: '', eat: false })
    clearTimeout(s.current.long)
    if (ev.pointerType !== 'mouse') s.current.long = window.setTimeout(() => { s.current.eat = true; s.current.mode = 'v'; navigator.vibrate?.(12); onLong() }, 500)
  }
  const move = (ev: React.PointerEvent) => {
    const st = s.current
    if (!(ev.buttons & 1) && ev.pointerType === 'mouse') return
    const dx = ev.clientX - st.x0, dy = ev.clientY - st.y0
    if (!st.mode) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) { st.mode = 'h'; clearTimeout(st.long); row.current?.setPointerCapture(ev.pointerId) }
      else if (Math.abs(dy) > 8) { st.mode = 'v'; clearTimeout(st.long) }
    }
    if (st.mode !== 'h') return
    let x = st.base + dx
    const toEnd = x * e > 0
    const max = toEnd ? endW : startW
    const m = Math.abs(x)
    if (!max) x *= 0.15
    else if (m > max) x = Math.sign(x) * (max + (m - max) * 0.5)
    paint(x, false)
  }
  const up = () => {
    const st = s.current
    clearTimeout(st.long)
    if (st.mode !== 'h') return
    st.mode = ''; st.eat = true
    const x = st.x, side = x * e > 0 ? 'end' : 'start'
    const list = side === 'end' ? end : start, w = list.length * SW
    const full = (row.current?.offsetWidth || 360) * 0.62
    if (list.length && Math.abs(x) > full) {
      const a = side === 'end' ? list[list.length - 1] : list[0]
      onOpen(null); paint(0, true); navigator.vibrate?.(10); a.run(); return
    }
    const next = list.length && Math.abs(x) > w / 2 ? side : null
    onOpen(next)
    paint(next === 'end' ? e * endW : next === 'start' ? -e * startW : 0, true)
  }
  const acts = (list: SwipeAct[], side: 'start' | 'end') => (
    <div className={`sw-acts sw-${side}`} aria-hidden={open !== side}>
      {list.map((a) => (
        <button key={a.k} tabIndex={open === side ? 0 : -1} style={{ background: a.color }} onClick={() => { onOpen(null); a.run() }}>
          <Icon n={a.icon} size={22} /><small>{a.label}</small>
        </button>
      ))}
    </div>
  )
  return (
    <div ref={box} className="swipe" data-k={k}>
      {acts(start, 'start')}
      {acts(end, 'end')}
      <button ref={row} className={className}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClick={() => { if (s.current.eat) { s.current.eat = false; return } if (open) onOpen(null); else onTap() }}
        onContextMenu={(ev) => { ev.preventDefault(); onLong() }}>
        {children}
      </button>
    </div>
  )
}
