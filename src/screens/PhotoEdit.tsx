import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { Icon, toast } from '../ui'

/* Photo editor before sending (WhatsApp style): crop + rotate, draw, text, undo.
   Everything is kept in the pixels of the rotated photo ("base"), so the edit stays sharp when it is saved. */

type Pt = [number, number]
type Stroke = { color: string; w: number; pts: Pt[] }
type Txt = { id: number; s: string; color: string; x: number; y: number; size: number; bg: boolean }
type Rect = { x: number; y: number; w: number; h: number }
type Snap = { rot: number; crop: Rect; strokes: Stroke[]; texts: Txt[] }
type Mode = null | 'crop' | 'draw'

const MAXSIDE = 3200
const COLORS = ['#ffffff', '#000000', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#af52de']
const BRUSH = [4, 8, 16] // on-screen pixels

const loadImg = (f: Blob) => new Promise<HTMLImageElement>((ok, no) => {
  const u = URL.createObjectURL(f)
  const i = new Image()
  i.onload = () => { ok(i); URL.revokeObjectURL(u) }
  i.onerror = () => { no(new Error('image')); URL.revokeObjectURL(u) }
  i.src = u
})

/** The photo turned by rot quarter turns (clockwise), at most MAXSIDE pixels long. */
const makeBase = (img: HTMLImageElement, rot: number) => {
  const k = Math.min(1, MAXSIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k)
  const c = document.createElement('canvas')
  const side = rot % 2 === 1
  c.width = side ? h : w; c.height = side ? w : h
  const g = c.getContext('2d')!
  g.translate(c.width / 2, c.height / 2)
  g.rotate((rot * Math.PI) / 2)
  g.drawImage(img, -w / 2, -h / 2, w, h)
  return c
}

const font = (size: number) => `600 ${size}px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif`
const lines = (s: string) => s.split('\n')

/** Box of a text in base pixels (for hit tests and the background). */
const textBox = (g: CanvasRenderingContext2D, x: Txt) => {
  g.font = font(x.size)
  const ls = lines(x.s)
  const w = Math.max(...ls.map((l) => g.measureText(l).width)) + x.size * 0.7
  const h = ls.length * x.size * 1.25 + x.size * 0.35
  return { x: x.x - w / 2, y: x.y - h / 2, w, h }
}

const drawStroke = (g: CanvasRenderingContext2D, s: Stroke) => {
  g.strokeStyle = s.color; g.lineWidth = s.w; g.lineCap = 'round'; g.lineJoin = 'round'
  g.beginPath()
  const p = s.pts
  g.moveTo(p[0][0], p[0][1])
  if (p.length === 1) g.lineTo(p[0][0] + 0.01, p[0][1])
  for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2)
  if (p.length > 1) g.lineTo(p[p.length - 1][0], p[p.length - 1][1])
  g.stroke()
}

const drawText = (g: CanvasRenderingContext2D, x: Txt) => {
  const b = textBox(g, x)
  const dark = ['#ffffff', '#ffcc00'].includes(x.color)
  if (x.bg) {
    g.fillStyle = x.color
    g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, x.size * 0.3); g.fill()
  }
  g.font = font(x.size); g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillStyle = x.bg ? (dark ? '#000' : '#fff') : x.color
  g.shadowColor = x.bg ? 'transparent' : '#0009'; g.shadowBlur = x.bg ? 0 : x.size * 0.15
  const ls = lines(x.s)
  ls.forEach((l, i) => g.fillText(l, x.x, x.y + (i - (ls.length - 1) / 2) * x.size * 1.25))
  g.shadowColor = 'transparent'; g.shadowBlur = 0
}

/** Turn every point a quarter clockwise inside a picture of height h (base before the turn). */
const turnPt = (h: number) => ([x, y]: Pt): Pt => [h - y, x]

export const PhotoEdit = ({ file, onDone, onClose }: { file: File; onDone: (f: File) => void; onClose: () => void }) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [snap, setSnap] = useState<Snap | null>(null)
  const hist = useRef<Snap[]>([])
  const [, bump] = useState(0) // redraw request for live strokes/drags
  const [mode, setMode] = useState<Mode>(null)
  const [color, setColor] = useState(COLORS[2])
  const [brush, setBrush] = useState(1)
  const [edit, setEdit] = useState<Txt | null>(null) // text being typed
  const [busy, setBusy] = useState(false)
  const cv = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const live = useRef<Stroke | null>(null)
  const drag = useRef<null | { kind: 'text'; id: number; dx: number; dy: number; moved: boolean; before: Snap } | { kind: 'crop'; edge: string; start: Pt; rect: Rect; before: Snap }>(null)

  useEffect(() => {
    loadImg(file).then((i) => {
      setImg(i)
      const b = makeBase(i, 0)
      setSnap({ rot: 0, crop: { x: 0, y: 0, w: b.width, h: b.height }, strokes: [], texts: [] })
    }).catch(() => { toast(t('error')); onClose() })
  }, [file])
  const base = useRef<{ rot: number; c: HTMLCanvasElement } | null>(null)
  if (img && snap && base.current?.rot !== snap.rot) base.current = { rot: snap.rot, c: makeBase(img, snap.rot) }

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // What part of the photo is on screen, and how big.
  const view = () => {
    const b = base.current!.c
    const v = mode === 'crop' ? { x: 0, y: 0, w: b.width, h: b.height } : snap!.crop
    const pad = mode === 'crop' ? 28 : 0
    const k = Math.min((size.w - pad * 2) / v.w, (size.h - pad * 2) / v.h)
    return { v, k, ox: (size.w - v.w * k) / 2, oy: (size.h - v.h * k) / 2 }
  }
  const toBase = (e: { clientX: number; clientY: number }): Pt => {
    const r = cv.current!.getBoundingClientRect()
    const { v, k, ox, oy } = view()
    return [(e.clientX - r.left - ox) / k + v.x, (e.clientY - r.top - oy) / k + v.y]
  }

  // Draw the screen.
  useEffect(() => {
    const c = cv.current
    if (!c || !snap || !base.current || !size.w) return
    const dpr = devicePixelRatio || 1
    c.width = Math.round(size.w * dpr); c.height = Math.round(size.h * dpr)
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, size.w, size.h)
    const { v, k, ox, oy } = view()
    const b = base.current.c
    g.drawImage(b, v.x, v.y, v.w, v.h, ox, oy, v.w * k, v.h * k)
    g.save()
    g.beginPath(); g.rect(ox, oy, v.w * k, v.h * k); g.clip()
    g.translate(ox - v.x * k, oy - v.y * k); g.scale(k, k)
    snap.strokes.forEach((s) => drawStroke(g, s))
    if (live.current) drawStroke(g, live.current)
    snap.texts.forEach((x) => { if (x.id !== edit?.id) drawText(g, x) })
    g.restore()
    if (mode === 'crop') {
      const cr = snap.crop
      const X = ox + (cr.x - v.x) * k, Y = oy + (cr.y - v.y) * k, W = cr.w * k, H = cr.h * k
      g.fillStyle = '#000a'
      g.beginPath(); g.rect(ox, oy, v.w * k, v.h * k); g.rect(X, Y, W, H); g.fill('evenodd')
      g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(X, Y, W, H)
      g.strokeStyle = '#fff6'; g.lineWidth = 1
      for (let i = 1; i < 3; i++) {
        g.beginPath(); g.moveTo(X + (W * i) / 3, Y); g.lineTo(X + (W * i) / 3, Y + H); g.stroke()
        g.beginPath(); g.moveTo(X, Y + (H * i) / 3); g.lineTo(X + W, Y + (H * i) / 3); g.stroke()
      }
      g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineCap = 'square'
      const L = Math.min(22, W / 3, H / 3)
      for (const [cx, cy, sx, sy] of [[X, Y, 1, 1], [X + W, Y, -1, 1], [X, Y + H, 1, -1], [X + W, Y + H, -1, -1]]) {
        g.beginPath(); g.moveTo(cx, cy + sy * L); g.lineTo(cx, cy); g.lineTo(cx + sx * L, cy); g.stroke()
      }
    }
  })

  const push = (next: Snap) => { hist.current.push(snap!); setSnap(next) }
  const undo = () => { const p = hist.current.pop(); if (p) setSnap(p) }

  const hitText = (p: Pt) => {
    const g = cv.current!.getContext('2d')!
    for (let i = snap!.texts.length - 1; i >= 0; i--) {
      const x = snap!.texts[i], b = textBox(g, x)
      if (p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h) return x
    }
    return null
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!snap || edit || e.button > 0) return
    const p = toBase(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (mode === 'crop') {
      const { k } = view(), cr = snap.crop, near = 26 / k
      const l = Math.abs(p[0] - cr.x) < near, r = Math.abs(p[0] - (cr.x + cr.w)) < near
      const tp = Math.abs(p[1] - cr.y) < near, bt = Math.abs(p[1] - (cr.y + cr.h)) < near
      const inside = p[0] > cr.x && p[0] < cr.x + cr.w && p[1] > cr.y && p[1] < cr.y + cr.h
      const edge = (tp ? 't' : bt ? 'b' : '') + (l ? 'l' : r ? 'r' : '')
      if (edge || inside) drag.current = { kind: 'crop', edge: edge || 'move', start: p, rect: { ...cr }, before: snap }
      return
    }
    const hit = mode === 'draw' ? null : hitText(p)
    if (hit) { drag.current = { kind: 'text', id: hit.id, dx: p[0] - hit.x, dy: p[1] - hit.y, moved: false, before: snap }; return }
    if (mode === 'draw') {
      const { k } = view()
      live.current = { color, w: BRUSH[brush] / k, pts: [p] }
      bump((n) => n + 1)
    }
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toBase(e)
    if (live.current) { live.current.pts.push(p); bump((n) => n + 1); return }
    const d = drag.current
    if (!d || !snap) return
    if (d.kind === 'text') {
      d.moved = true
      setSnap({ ...snap, texts: snap.texts.map((x) => (x.id === d.id ? { ...x, x: p[0] - d.dx, y: p[1] - d.dy } : x)) })
      return
    }
    const b = base.current!.c, min = 40 / view().k
    let { x, y, w, h } = d.rect
    const dx = p[0] - d.start[0], dy = p[1] - d.start[1]
    if (d.edge === 'move') {
      x = Math.max(0, Math.min(b.width - w, x + dx)); y = Math.max(0, Math.min(b.height - h, y + dy))
    } else {
      if (d.edge.includes('l')) { const nx = Math.max(0, Math.min(x + w - min, x + dx)); w += x - nx; x = nx }
      if (d.edge.includes('r')) w = Math.max(min, Math.min(b.width - x, w + dx))
      if (d.edge.includes('t')) { const ny = Math.max(0, Math.min(y + h - min, y + dy)); h += y - ny; y = ny }
      if (d.edge.includes('b')) h = Math.max(min, Math.min(b.height - y, h + dy))
    }
    setSnap({ ...snap, crop: { x, y, w, h } })
  }
  const up = () => {
    if (live.current && snap) {
      const s = live.current
      live.current = null
      push({ ...snap, strokes: [...snap.strokes, s] })
      return
    }
    const d = drag.current
    drag.current = null
    if (!d || !snap) return
    if (d.kind === 'text' && !d.moved) { const x = snap.texts.find((q) => q.id === d.id); if (x) setEdit(x); return }
    hist.current.push(d.before) // the drag is one step for undo
  }

  const rotate = () => {
    if (!snap) return
    const H = base.current!.c.height, f = turnPt(H), c = snap.crop
    push({
      rot: (snap.rot + 1) % 4,
      crop: { x: H - (c.y + c.h), y: c.x, w: c.h, h: c.w },
      strokes: snap.strokes.map((s) => ({ ...s, pts: s.pts.map(f) })),
      texts: snap.texts.map((x) => { const [nx, ny] = f([x.x, x.y]); return { ...x, x: nx, y: ny } }),
    })
  }
  const resetCrop = () => { const b = base.current!.c; push({ ...snap!, crop: { x: 0, y: 0, w: b.width, h: b.height } }) }

  const newText = () => {
    if (!snap) return
    setMode(null)
    const c = snap.crop
    setEdit({ id: Date.now(), s: '', color: COLORS[0], x: c.x + c.w / 2, y: c.y + c.h / 2, size: Math.round(Math.min(c.w, c.h) * 0.08), bg: false })
  }
  const saveText = () => {
    if (!edit || !snap) return
    const s = edit.s.trim()
    const had = snap.texts.some((x) => x.id === edit.id)
    if (!s && !had) { setEdit(null); return }
    push({ ...snap, texts: s ? (had ? snap.texts.map((x) => (x.id === edit.id ? { ...edit, s } : x)) : [...snap.texts, { ...edit, s }]) : snap.texts.filter((x) => x.id !== edit.id) })
    setEdit(null)
  }

  const done = async () => {
    if (!snap || !base.current || busy) return
    if (!hist.current.length) return onClose() // nothing changed: keep the original
    setBusy(true)
    const c = snap.crop, out = document.createElement('canvas')
    out.width = Math.round(c.w); out.height = Math.round(c.h)
    const g = out.getContext('2d')!
    g.drawImage(base.current.c, c.x, c.y, c.w, c.h, 0, 0, out.width, out.height)
    g.translate(-c.x, -c.y)
    snap.strokes.forEach((s) => drawStroke(g, s))
    snap.texts.forEach((x) => drawText(g, x))
    out.toBlob((b) => {
      setBusy(false)
      if (!b) return toast(t('error'))
      onDone(new File([b], (file.name.replace(/\.[^.]+$/, '') || 'photo') + '.jpg', { type: 'image/jpeg' }))
    }, 'image/jpeg', 0.93)
  }

  return (
    <div className="pe" role="dialog" aria-modal="true" aria-label={t('editPhoto')}>
      <div className="pe-top">
        <button className="icon" onClick={onClose} aria-label={t('cancel')}><Icon n="close" /></button>
        <button className="icon" onClick={undo} disabled={!hist.current.length} aria-label={t('undo')}><Icon n="undo" /></button>
        <span className="pe-sp" />
        <button className={`icon${mode === 'crop' ? ' on' : ''}`} onClick={() => setMode((m) => (m === 'crop' ? null : 'crop'))} aria-pressed={mode === 'crop'} aria-label={t('crop')}><Icon n="crop" /></button>
        <button className="icon" onClick={newText} aria-label={t('addText')}><Icon n="text" /></button>
        <button className={`icon${mode === 'draw' ? ' on' : ''}`} onClick={() => setMode((m) => (m === 'draw' ? null : 'draw'))} aria-pressed={mode === 'draw'} aria-label={t('draw')}
          style={mode === 'draw' ? { color } : undefined}><Icon n="brush" /></button>
      </div>
      <div className="pe-stage" ref={stage}>
        <canvas ref={cv} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className={mode === 'draw' ? 'draw' : mode === 'crop' ? 'crop' : ''} />
      </div>
      <div className="pe-bot">
        {mode === 'draw' && (
          <div className="pe-tools">
            {BRUSH.map((b, i) => <button key={b} className={`pe-size${brush === i ? ' on' : ''}`} onClick={() => setBrush(i)} aria-label={`${b}`}><i style={{ width: b + 4, height: b + 4 }} /></button>)}
            <span className="pe-sep" />
            {COLORS.map((c) => <button key={c} className={`pe-col${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}
          </div>
        )}
        {mode === 'crop' && (
          <div className="pe-tools">
            <button className="pe-btn" onClick={rotate}><Icon n="rotate" /> {t('rotate')}</button>
            <button className="pe-btn" onClick={resetCrop}>{t('reset')}</button>
            <button className="pe-btn on" onClick={() => setMode(null)}><Icon n="check" /> {t('done')}</button>
          </div>
        )}
        {!mode && <button className="pe-done" onClick={done} disabled={busy} aria-label={t('done')}><Icon n="check" size={28} /></button>}
      </div>
      {edit && (
        <div className="pe-txt" onClick={saveText}>
          <textarea autoFocus dir="auto" value={edit.s} rows={Math.min(4, lines(edit.s).length)} maxLength={300}
            onClick={(e) => e.stopPropagation()} onChange={(e) => setEdit({ ...edit, s: e.target.value })}
            style={{ color: edit.bg ? (['#ffffff', '#ffcc00'].includes(edit.color) ? '#000' : '#fff') : edit.color, background: edit.bg ? edit.color : 'transparent' }}
            placeholder={t('typeHere')} />
          <div className="pe-tools" onClick={(e) => e.stopPropagation()}>
            <button className={`pe-bg${edit.bg ? ' on' : ''}`} onClick={() => setEdit({ ...edit, bg: !edit.bg })} aria-pressed={edit.bg} aria-label={t('textBg')}>A</button>
            <input type="range" min={0.03} max={0.2} step={0.005} value={edit.size / Math.min(snap!.crop.w, snap!.crop.h)} aria-label={t('textSize')}
              onChange={(e) => setEdit({ ...edit, size: Math.round(Number(e.target.value) * Math.min(snap!.crop.w, snap!.crop.h)) })} />
            {COLORS.map((c) => <button key={c} className={`pe-col${edit.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setEdit({ ...edit, color: c })} aria-label={c} />)}
            <button className="pe-btn on" onClick={saveText}><Icon n="check" /> {t('done')}</button>
          </div>
        </div>
      )}
    </div>
  )
}
