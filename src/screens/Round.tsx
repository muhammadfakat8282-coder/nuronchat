import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { audioMode } from '../audio'
import { Icon, toast } from '../ui'

const MAX = 60 // seconds

// H.264 + AAC in MP4 plays everywhere (iPhone records this); else WebM VP8 + Opus (Chromium's plain MP4 can hold Opus).
const videoMime = () => ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']
  .find((x) => MediaRecorder.isTypeSupported?.(x)) || ''

/** A square still from the camera (centre crop), used as the bubble's picture until it plays. */
const grab = (v: HTMLVideoElement) => new Promise<Blob | null>((res) => {
  const s = Math.min(v.videoWidth, v.videoHeight)
  if (!s) return res(null)
  const c = document.createElement('canvas')
  c.width = c.height = 320
  try {
    c.getContext('2d')!.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, 320, 320)
    c.toBlob(res, 'image/jpeg', 0.8)
  } catch { res(null) }
})

/** Round video message recorder: front camera in a circle, tap to record (up to 60 s), then send or throw away. */
export const RoundRec = ({ onSend, onClose }: { onSend: (f: File, sec: number, thumb: Blob | null) => void; onClose: () => void }) => {
  const v = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [front, setFront] = useState(true)
  const [rec, setRec] = useState<number | null>(null) // start time while recording
  const [now, setNow] = useState(0)
  const r = useRef<{ mr: MediaRecorder; chunks: Blob[]; thumb: Promise<Blob | null>; keep: boolean } | null>(null)

  // Camera on (again when flipped); everything off when the recorder closes.
  useEffect(() => {
    let off = false, s: MediaStream | null = null
    audioMode('play-and-record')
    navigator.mediaDevices?.getUserMedia({
      video: { facingMode: front ? 'user' : 'environment', width: { ideal: 640 }, height: { ideal: 640 }, aspectRatio: { ideal: 1 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    }).then((x) => { if (off) { x.getTracks().forEach((k) => k.stop()); return } s = x; setStream(x) })
      .catch(() => { if (!off) { toast(t('camAllow')); onClose() } })
    return () => { off = true; s?.getTracks().forEach((k) => k.stop()) }
  }, [front])
  useEffect(() => () => { const x = r.current; if (x) { x.keep = false; if (x.mr.state !== 'inactive') x.mr.stop() } audioMode('auto') }, [])
  useEffect(() => { const el = v.current; if (el && stream) { el.srcObject = stream; el.play().catch(() => {}) } }, [stream])

  const start = () => {
    if (!stream || r.current) return
    const mime = videoMime()
    let mr: MediaRecorder
    try { mr = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 96_000 }) } catch { return toast(t('error')) }
    const x = { mr, chunks: [] as Blob[], thumb: grab(v.current!), keep: false }
    const at = Date.now()
    mr.ondataavailable = (e) => { if (e.data.size) x.chunks.push(e.data) }
    mr.onstop = async () => {
      if (!x.keep) return
      const type = (mr.mimeType || mime || 'video/webm').split(';')[0]
      const blob = new Blob(x.chunks, { type })
      const sec = (Date.now() - at) / 1000
      if (sec < 1 || !blob.size) return
      onSend(new File([blob], `round.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type }), sec, await x.thumb)
    }
    mr.start(500)
    r.current = x
    setRec(at); setNow(at)
    navigator.vibrate?.(15)
  }
  const stop = (keep: boolean) => {
    const x = r.current
    if (!x) return onClose()
    x.keep = keep
    r.current = null
    if (x.mr.state !== 'inactive') x.mr.stop()
    onClose()
  }
  useEffect(() => {
    if (rec === null) return
    const id = setInterval(() => { const n = Date.now(); setNow(n); if (n - rec >= MAX * 1000) stop(true) }, 100)
    return () => clearInterval(id)
  }, [rec])

  const sec = rec === null ? 0 : (now - rec) / 1000
  const C = 2 * Math.PI * 49
  return (
    <div className="rnd" role="dialog" aria-modal="true" aria-label={t('roundVideo')}>
      <div className="rnd-top">
        <button className="icon" onClick={() => stop(false)} aria-label={t('cancel')}><Icon n="close" /></button>
        <span className={`rnd-t${rec !== null ? ' on' : ''}`}>{rec !== null && <i />}{`${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`}</span>
        <span style={{ width: 44 }} />
      </div>
      <div className="rnd-c">
        <video ref={v} muted playsInline autoPlay className={front ? 'mirror' : ''} />
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="49" className="rnd-bg" />
          <circle cx="50" cy="50" r="49" className="rnd-p" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, sec / MAX))} />
        </svg>
      </div>
      <p className="rnd-h">{t(rec === null ? 'roundHint' : 'roundRecHint')}</p>
      <div className="rnd-b">
        {rec === null
          ? <button className="icon" onClick={() => setFront((f) => !f)} aria-label={t('flip')}><Icon n="flip" /></button>
          : <button className="icon danger" onClick={() => stop(false)} aria-label={t('cancel')}><Icon n="trash" /></button>}
        {rec === null
          ? <button className="rnd-rec" onClick={start} disabled={!stream} aria-label={t('record')}><i /></button>
          : <button className="rnd-send" onClick={() => stop(true)} aria-label={t('send')}><Icon n="send" size={28} /></button>}
        <span style={{ width: 44 }} />
      </div>
    </div>
  )
}
