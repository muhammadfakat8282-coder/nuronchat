import { useEffect, useRef, useState } from 'react'
import { accept, decline, flipCam, hangUp, toggleCam, toggleMute, useCall } from '../call'
import { t, useLang } from '../i18n'
import { Avatar, Icon, toast } from '../ui'

const Vid = ({ s, muted, className, onClick }: { s?: MediaStream; muted?: boolean; className: string; onClick?: () => void }) => {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { const v = ref.current; if (v && v.srcObject !== (s || null)) { v.srcObject = s || null; v.play().catch(() => {}) } })
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} onClick={onClick} />
}

const clock = (ms: number) => { const n = Math.floor(ms / 1000); const h = Math.floor(n / 3600); const mm = String(Math.floor(n / 60) % 60).padStart(h ? 2 : 1, '0'); return `${h ? h + ':' : ''}${mm}:${String(n % 60).padStart(2, '0')}` }

/** Full-screen call: ringing (in or out), connecting, talking. */
export const CallScreen = () => {
  useLang()
  const c = useCall()
  const [, tick] = useState(0)
  const [small, setSmall] = useState(false)
  const [swap, setSwap] = useState(false)
  useEffect(() => { if (c?.phase !== 'live') return; const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id) }, [c?.phase])
  useEffect(() => { if (!c) { setSmall(false); setSwap(false) } }, [c])
  if (!c) return null

  const remoteVideo = c.video && !c.peerCamOff && !!c.remote?.getVideoTracks().length && c.phase === 'live'
  // Tap the small window to swap: my camera big, the other side small (WhatsApp). Only while both pictures are on.
  const swapped = swap && remoteVideo && !c.camOff
  const status = c.phase === 'ended' ? (c.end === 'ended' ? t('callEnded') : callEnd(c.end))
    : c.phase === 'live' ? clock(Date.now() - (c.since || Date.now()))
    : c.phase === 'connecting' ? t('connecting')
    : c.dir === 'in' ? t(c.video ? 'incomingVideo' : 'incomingCall') : t('ringing')

  // Minimised: the pill on top, and the other side keeps playing (sound always; the picture in a small window).
  // Without this element the call went silent and frozen while you looked at a chat.
  if (small && c.phase !== 'ended') return (
    <>
      <button className="callpill" onClick={() => setSmall(false)}>
        <Icon n={c.video ? 'vid' : 'phone'} size={18} /> <b className="ell">{c.peer.name}</b> <span>{status}</span>
      </button>
      <button className={remoteVideo ? 'callmini' : 'call-keep'} onClick={() => setSmall(false)} aria-label={c.peer.name} tabIndex={remoteVideo ? 0 : -1}>
        <Vid s={c.remote} className="" />
      </button>
    </>
  )

  return (
    <div className={`callv${remoteVideo ? ' has-video' : ''}`} role="dialog" aria-modal="true" aria-label={c.peer.name}>
      {/* Audio always plays from this element; for video calls it also shows the picture. */}
      <Vid s={c.remote} className={`remote${remoteVideo ? '' : ' hide'}${swapped ? ' small' : ''}`} onClick={swapped ? () => setSwap(false) : undefined} />
      {!remoteVideo && (
        <div className="call-who">
          <Avatar name={c.peer.name} url={c.peer.avatar} id={c.peer.id} size={120} />
        </div>
      )}
      <div className="call-top">
        {c.phase !== 'ended' && c.dir === 'out' || c.phase === 'live' || c.phase === 'connecting'
          ? <button className="icon" onClick={() => setSmall(true)} aria-label={t('back')}><Icon n="down" /></button> : <span />}
        <div className="call-t">
          <b className="ell">{c.peer.name}</b>
          <small>{status}</small>
        </div>
        <span />
      </div>
      {c.video && c.local && <Vid s={c.local} muted className={`local${c.front ? ' mirror' : ''}${c.camOff ? ' hide' : ''}${swapped ? ' big' : ''}`} onClick={remoteVideo && !swapped ? () => setSwap(true) : undefined} />}
      <div className="call-btns">
        {c.dir === 'in' && c.phase === 'ringing' ? (
          <>
            <button className="cb red" onClick={decline} aria-label={t('decline')}><Icon n="phone" size={28} /><small>{t('decline')}</small></button>
            <button className="cb green" onClick={async () => { const e = await accept(); if (e === 'denied') toast(t('camDenied')) }} aria-label={t('accept')}>
              <Icon n={c.video ? 'vid' : 'phone'} size={28} /><small>{t('accept')}</small>
            </button>
          </>
        ) : c.phase !== 'ended' && (
          <>
            <button className={`cb${c.muted ? ' on' : ''}`} onClick={toggleMute} aria-pressed={c.muted} aria-label={t('muteMic')}><Icon n={c.muted ? 'micOff' : 'mic'} size={26} /><small>{t('muteMic')}</small></button>
            {c.video && <button className={`cb${c.camOff ? ' on' : ''}`} onClick={toggleCam} aria-pressed={c.camOff} aria-label={t('camera')}><Icon n={c.camOff ? 'vidOff' : 'vid'} size={26} /><small>{t('camera')}</small></button>}
            {c.video && <button className="cb" onClick={flipCam} aria-label={t('flip')}><Icon n="flip" size={26} /><small>{t('flip')}</small></button>}
            <button className="cb red" onClick={hangUp} aria-label={t('hangUp')}><Icon n="phone" size={28} /><small>{t('hangUp')}</small></button>
          </>
        )}
      </div>
    </div>
  )
}

const callEnd = (e?: string) => t(e === 'declined' ? 'callDeclined' : e === 'busy' ? 'callBusy' : e === 'missed' ? 'callNoAnswer' : e === 'failed' ? 'callFailed' : 'callEnded')
