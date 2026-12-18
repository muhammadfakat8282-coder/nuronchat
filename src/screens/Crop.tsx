import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t, useLang } from '../i18n'

const OUT = 512

/** Square crop for profile and group photos: drag to move, pinch / wheel / slider to zoom. Resolves a 512x512 JPEG. */
export const Crop = ({ file, onDone, onCancel }: { file: File; onDone: (b: Blob) => void; onCancel: () => void }) => {
  useLang()
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [box, setBox] = useState(300)
  const [z, setZ] = useState(1)
  const [p, setP] = useState({ x: 0, y: 0 })
  const wrap = useRef<HTMLDivElement>(null)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d: number; z: number } | null>(null)

  const cancel = useRef(onCancel)
  cancel.current = onCancel
  useEffect(() => {
    const u = URL.createObjectURL(file)
    const i = new Image()
    let live = true
    i.onload = () => { if (live) setImg(i) }
    i.onerror = () => { if (live) cancel.current() }
    i.src = u
    return () => { live = false; URL.revokeObjectURL(u) }
  }, [file])

  useEffect(() => {
    const fit = () => setBox(Math.min(window.innerWidth - 48, window.innerHeight - 260, 420))
    fit(); window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  // Base scale: the short side fills the circle.
  const base = img ? box / Math.min(img.width, img.height) : 1
  const w = img ? img.width * base * z : 0
  const h = img ? img.height * base * z : 0
  const clamp = (q: { x: number; y: number }, zz = z) => {
    if (!img) return q
    const mx = (img.width * base * zz - box) / 2, my = (img.height * base * zz - box) / 2
    return { x: Math.max(-mx, Math.min(mx, q.x)), y: Math.max(-my, Math.min(my, q.y)) }
  }
  const zoom = (nz: number) => { const zz = Math.max(1, Math.min(4, nz)); setZ(zz); setP((q) => clamp(q, zz)) }

  const down = (e: React.PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }) }
  const move = (e: React.PointerEvent) => {
    const prev = pts.current.get(e.pointerId)
    if (!prev) return
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (!pinch.current) pinch.current = { d, z }
      else zoom(pinch.current.z * (d / pinch.current.d))
      return
    }
    setP((q) => clamp({ x: q.x + e.clientX - prev.x, y: q.y + e.clientY - prev.y }))
  }
  const up = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null }

  const done = () => {
    if (!img) return
    const c = document.createElement('canvas')
    c.width = c.height = OUT
    const k = OUT / box
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, OUT, OUT)
    g.drawImage(img, (box / 2 + p.x - w / 2) * k, (box / 2 + p.y - h / 2) * k, w * k, h * k)
    c.toBlob((b) => b && onDone(b), 'image/jpeg', 0.88)
  }

  return createPortal(
    <div className="crop" role="dialog" aria-label={t('cropTitle')}>
      <p className="crop-t">{t('cropTitle')}</p>
      <div ref={wrap} className="crop-box" style={{ width: box, height: box }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={(e) => zoom(z * (e.deltaY < 0 ? 1.08 : 0.92))}>
        {img && <img src={img.src} alt="" draggable={false} style={{ width: w, height: h, transform: `translate(${p.x - w / 2 + box / 2}px, ${p.y - h / 2 + box / 2}px)` }} />}
        <div className="crop-ring" />
      </div>
      <input className="crop-z" type="range" min={1} max={4} step={0.01} value={z} onChange={(e) => zoom(+e.target.value)} aria-label="zoom" />
      <div className="crop-b">
        <button type="button" className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
        <button type="button" className="btn" onClick={done} disabled={!img}>{t('done')}</button>
      </div>
    </div>,
    document.body,
  )
}
