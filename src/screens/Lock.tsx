import { useEffect, useRef, useState } from 'react'
import { t, useLang } from '../i18n'
import { bioUnlock, checkPin, clearLock, getLock, setPin, unlock, useLocked } from '../lock'
import { sb } from '../sb'
import { disablePush } from '../push'
import { Icon, Logo } from '../ui'

const LEN = 4

/** Four dots and a number pad. Calls onDone with the 4 digits; `bad` shakes the dots. */
const PinPad = ({ title, hint, onDone, bio, onBio, bad, wait }: {
  title: string; hint?: string; onDone: (pin: string) => void; bio?: boolean; onBio?: () => void; bad?: number; wait?: number
}) => {
  const [pin, setPinS] = useState('')
  const [shake, setShake] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setShake(true); setPinS(''); navigator.vibrate?.([30, 40, 30])
    const id = setTimeout(() => setShake(false), 450)
    return () => clearTimeout(id)
  }, [bad])
  const press = (d: string) => {
    if (wait) return
    setPinS((p) => {
      if (p.length >= LEN) return p
      const n = p + d
      if (n.length === LEN) setTimeout(() => onDone(n), 120)
      return n
    })
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') setPinS((p) => p.slice(0, -1))
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  return (
    <div className="pinpad">
      <h2>{title}</h2>
      <p className="muted">{wait ? t('pinWait', { n: wait }) : hint || '\u00a0'}</p>
      <div className={`pin-dots${shake ? ' shake' : ''}`} dir="ltr" aria-label={`${pin.length}/${LEN}`}>
        {Array.from({ length: LEN }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}
      </div>
      <div className="pin-keys" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)}>{d}</button>)}
        {bio && onBio ? <button className="pin-x" onClick={onBio} aria-label={t('useBio')}><Icon n="faceid" size={30} /></button> : <span />}
        <button onClick={() => press('0')}>0</button>
        <button className="pin-x" onClick={() => setPinS((p) => p.slice(0, -1))} aria-label="⌫" disabled={!pin}><Icon n="back" size={26} /></button>
      </div>
    </div>
  )
}

/** Covers the whole app while it is locked. */
export const LockScreen = () => {
  useLang()
  const locked = useLocked()
  const [bad, setBad] = useState(0)
  const [tries, setTries] = useState(0)
  const [wait, setWait] = useState(0)
  const [forgot, setForgot] = useState(false)
  const cfg = getLock()
  // With Face ID / fingerprint on, the lock starts with a Face ID screen: one tap anywhere opens Face ID at once.
  // (Safari shows Face ID directly only after a tap; called on its own it first shows a 'Sign in with passkey' sheet.)
  const [pinMode, setPinMode] = useState(!cfg?.bio)
  const [asking, setAsking] = useState(false)
  useEffect(() => { if (locked) setPinMode(!getLock()?.bio) }, [locked])
  const face = async () => {
    if (asking) return
    setAsking(true)
    const ok = await bioUnlock()
    setAsking(false)
    if (!ok) setPinMode(true)
  }
  useEffect(() => {
    if (!wait) return
    const id = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(id)
  }, [wait])
  if (!locked || !cfg) return null
  const done = async (pin: string) => {
    if (await checkPin(pin)) { setTries(0); unlock(); return }
    const n = tries + 1
    setTries(n); setBad((b) => b + 1)
    if (n % 5 === 0) setWait(30)
  }
  const signOut = async () => {
    await disablePush(true).catch(() => {})
    clearLock()
    await sb.auth.signOut()
    localStorage.removeItem('nuronchat:urls')
  }
  return (
    <div className="lockscr" role="dialog" aria-modal="true" aria-label={t('appLock')}>
      {!pinMode ? (
        <button className="lock-face" onClick={face}>
          <div className="lock-logo"><Logo size={60} /></div>
          <h2>{t('lockedTitle')}</h2>
          <span className={`lock-fi${asking ? ' on' : ''}`}><Icon n="faceid" size={64} /></span>
          <p className="muted">{t('tapFaceId')}</p>
        </button>
      ) : (
        <>
          <div className="lock-logo"><Logo size={60} /></div>
          <PinPad title={t('enterPin')} hint={tries ? t('wrongPin') : undefined} onDone={done} bad={bad} wait={wait}
            bio={!!cfg.bio} onBio={face} />
        </>
      )}
      {!pinMode
        ? <button className="link" onClick={() => setPinMode(true)}>{t('usePin')}</button>
        : <button className="link" onClick={() => setForgot(true)}>{t('forgotPin')}</button>}
      {forgot && (
        <div className="scrim" onClick={() => setForgot(false)}>
          <div className="dlg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <p>{t('forgotPinText')}</p>
            <div className="row end">
              <button className="btn ghost" onClick={() => setForgot(false)}>{t('cancel')}</button>
              <button className="btn danger" onClick={signOut}>{t('logout')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Settings: choose a passcode (enter it twice). `check` asks for the current one first. */
export const PinSetup = ({ check, onDone, onClose }: { check?: boolean; onDone: () => void; onClose: () => void }) => {
  const [step, setStep] = useState<'old' | 'new' | 'again'>(check ? 'old' : 'new')
  const [first, setFirst] = useState('')
  const [bad, setBad] = useState(0)
  const [hint, setHint] = useState('')
  const done = async (pin: string) => {
    if (step === 'old') {
      if (await checkPin(pin)) { setStep('new'); setHint('') } else { setBad((b) => b + 1); setHint(t('wrongPin')) }
    } else if (step === 'new') { setFirst(pin); setStep('again'); setHint('') }
    else if (pin === first) { await setPin(pin); onDone() }
    else { setBad((b) => b + 1); setHint(t('pinMismatch')); setStep('new') }
  }
  return (
    <div className="lockscr setup" role="dialog" aria-modal="true">
      <button className="icon lock-close" onClick={onClose} aria-label={t('cancel')}><Icon n="close" /></button>
      <PinPad key={step} title={t(step === 'old' ? 'enterPin' : step === 'new' ? 'newPin' : 'repeatPin')} hint={hint} onDone={done} bad={bad} />
    </div>
  )
}
