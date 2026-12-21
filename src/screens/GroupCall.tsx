import { nick } from '../nicks'
import { useEffect, useRef, useState } from 'react'
import { acceptGroup, declineGroup, gFlipCam, gToggleCam, gToggleMute, leaveGroup, useGCall, type Member } from '../gcall'
import { t, useLang } from '../i18n'
import { Avatar, Icon, toast } from '../ui'

const Vid = ({ s, muted, className }: { s?: MediaStream; muted?: boolean; className: string }) => {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { const v = ref.current; if (v && v.srcObject !== (s || null)) { v.srcObject = s || null; v.play().catch(() => {}) } })
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} />
}

const clock = (ms: number) => { const n = Math.floor(ms / 1000); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` }

/** One person in the grid: their video, or their photo when the camera is off. Audio always plays. */
const Tile = ({ p, video, me, front }: { p: Member; video: boolean; me?: boolean; front?: boolean }) => {
  const showVideo = video && !p.camOff && !!p.stream?.getVideoTracks().length
  return (
    <div className={`gt${p.state === 'connecting' ? ' wait' : ''}`}>
      <Vid s={p.stream} muted={me} className={`${showVideo ? '' : 'hide'}${me && front ? ' mirror' : ''}`} />
      {!showVideo && <Avatar name={p.name} url={p.avatar} id={p.id} size={72} />}
      <span className="gt-n">{p.muted && <Icon n="micOff" size={14} />}<b className="ell">{me ? t('you') : nick(p.id) || p.name}</b></span>
    </div>
  )
}

/** Full-screen group call: incoming ring, then a grid of everyone in the call. */
export const GroupCallScreen = ({ me }: { me: { id: string; name: string; avatar_url: string | null } }) => {
  useLang()
  const c = useGCall()
  const [, tick] = useState(0)
  const [small, setSmall] = useState(false)
  useEffect(() => { if (c?.phase !== 'live') return; const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id) }, [c?.phase])
  useEffect(() => { if (!c) setSmall(false) }, [c])
  if (!c) return null

  const others = Object.values(c.peers)
  const status = c.phase === 'ended' ? (c.end === 'full' ? t('gcallFull') : t('callEnded'))
    : c.phase === 'ringing' ? t('gcallFrom', { n: c.from || '…' })
    : c.phase === 'joining' ? t('connecting')
    : !others.length ? t('gcallWaiting') : clock(Date.now() - (c.since || Date.now()))

  // Minimised: everyone's sound keeps playing from hidden elements (they used to go silent).
  if (small && c.phase !== 'ended' && c.phase !== 'ringing') return (
    <>
      <button className="callpill" onClick={() => setSmall(false)}>
        <Icon n={c.video ? 'vid' : 'phone'} size={18} /> <b className="ell">{c.title}</b> <span>{status}</span>
      </button>
      <div className="call-keep" aria-hidden="true">{others.map((p) => <Vid key={p.id} s={p.stream} className="" />)}</div>
    </>
  )

  const self: Member = { id: me.id, name: me.name, avatar: me.avatar_url, stream: c.local, camOff: c.camOff, muted: c.muted, state: 'live' }
  const all = [self, ...others]
  return (
    <div className="callv gcall" role="dialog" aria-modal="true" aria-label={c.title}>
      <div className="call-top">
        {c.phase === 'ringing' || c.phase === 'ended' ? <span /> : <button className="icon" onClick={() => setSmall(true)} aria-label={t('back')}><Icon n="down" /></button>}
        <div className="call-t">
          <b className="ell">{c.title}</b>
          <small>{status}</small>
        </div>
        <span />
      </div>
      {c.phase === 'ringing' ? (
        <div className="call-who"><Avatar name={c.title} id={c.chat} size={120} group /></div>
      ) : (
        <div className={`ggrid n${Math.min(all.length, 6)}`}>
          {all.map((p) => <Tile key={p.id} p={p} video={c.video} me={p.id === me.id} front={c.front} />)}
        </div>
      )}
      <div className="call-btns">
        {c.phase === 'ringing' ? (
          <>
            <button className="cb red" onClick={declineGroup} aria-label={t('decline')}><Icon n="phone" size={28} /><small>{t('decline')}</small></button>
            <button className="cb green" onClick={async () => { const e = await acceptGroup(); if (e === 'denied') toast(t('camDenied')); else if (e === 'gone') toast(t('callEnded')) }} aria-label={t('join')}>
              <Icon n={c.video ? 'vid' : 'phone'} size={28} /><small>{t('join')}</small>
            </button>
          </>
        ) : c.phase !== 'ended' && (
          <>
            <button className={`cb${c.muted ? ' on' : ''}`} onClick={gToggleMute} aria-pressed={c.muted} aria-label={t('muteMic')}><Icon n={c.muted ? 'micOff' : 'mic'} size={26} /><small>{t('muteMic')}</small></button>
            {c.video && <button className={`cb${c.camOff ? ' on' : ''}`} onClick={gToggleCam} aria-pressed={c.camOff} aria-label={t('camera')}><Icon n={c.camOff ? 'vidOff' : 'vid'} size={26} /><small>{t('camera')}</small></button>}
            {c.video && <button className="cb" onClick={gFlipCam} aria-label={t('flip')}><Icon n="flip" size={26} /><small>{t('flip')}</small></button>}
            <button className="cb red" onClick={leaveGroup} aria-label={t('hangUp')}><Icon n="phone" size={28} /><small>{t('hangUp')}</small></button>
          </>
        )}
      </div>
    </div>
  )
}
