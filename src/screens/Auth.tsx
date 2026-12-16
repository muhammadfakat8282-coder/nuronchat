import { useEffect, useRef, useState } from 'react'
import { COUNTRIES, flag, guessCountry, type Country } from '../countries'
import { LANGS, setLang, t, useLang } from '../i18n'
import { configured, loadMe, sb, shrink, uploadAvatar, type Profile } from '../sb'
import { Avatar, Icon, Logo } from '../ui'

const Langs = () => {
  const lang = useLang()
  return (
    <div className="langs" role="radiogroup" aria-label={t('language')}>
      {LANGS.map((l) => (
        <button key={l.id} role="radio" aria-checked={lang === l.id} className={lang === l.id ? 'on' : ''} onClick={() => setLang(l.id)}>{l.name}</button>
      ))}
    </div>
  )
}

export const Login = () => {
  useLang()
  const [step, setStep] = useState<'hi' | 'phone' | 'code'>('hi')
  const [country, setCountry] = useState<Country>(guessCountry)
  const [num, setNum] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [wait, setWait] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)

  const digits = num.replace(/\D/g, '').replace(/^0+/, '')
  const full = `+${country.code}${digits}`
  const ok = digits.length >= 6 && digits.length <= 13

  useEffect(() => { if (wait > 0) { const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id) } }, [wait])

  const send = async () => {
    if (!ok || busy) return
    setBusy(true); setErr('')
    const { error } = await sb.auth.signInWithOtp({ phone: full })
    setBusy(false)
    if (error) return setErr(t('smsFail'))
    setStep('code'); setCode(''); setWait(60)
    setTimeout(() => codeRef.current?.focus(), 50)
  }
  const verify = async (c = code) => {
    if (c.length !== 6 || busy) return
    setBusy(true); setErr('')
    const { error } = await sb.auth.verifyOtp({ phone: full, token: c, type: 'sms' })
    setBusy(false)
    if (error) { setErr(t('badCode')); setCode('') }
  }

  if (step === 'hi') return (
    <main className="auth hero">
      <div className="hero-art" aria-hidden="true">
        <div className="b b1">Салом! 👋</div>
        <div className="b b2 me">سلام، چطوری؟</div>
        <div className="b b3">Hello from Dushanbe</div>
        <div className="b b4 me">Merhaba! ✓✓</div>
      </div>
      <Logo size={72} />
      <h1>Nuronchat</h1>
      <p className="lead">{t('tagline')}</p>
      <Langs />
      {!configured && <p className="note">{t('noConfig')}</p>}
      <button className="btn big" disabled={!configured} onClick={() => setStep('phone')}>{t('start')}</button>
    </main>
  )

  if (step === 'phone') return (
    <main className="auth">
      <button className="icon flip top" onClick={() => setStep('hi')} aria-label={t('back')}><Icon n="back" /></button>
      <h2>{t('phoneTitle')}</h2>
      <p className="muted">{t('phoneHint')}</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); send() }}>
        <label className="field">
          <span>{t('country')}</span>
          <select id="country" value={`${country.iso}`} onChange={(e) => setCountry(COUNTRIES.find((c) => c.iso === e.target.value)!)}>
            {COUNTRIES.map((c) => <option key={c.iso} value={c.iso}>{flag(c.iso)} {c.name} +{c.code}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('phone')}</span>
          <div className="phone" dir="ltr">
            <b>+{country.code}</b>
            <input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" autoFocus value={num} onChange={(e) => setNum(e.target.value.replace(/[^\d\s-]/g, ''))} placeholder="90 123 4567" />
          </div>
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn big" disabled={!ok || busy}>{busy ? '…' : t('next')}</button>
      </form>
    </main>
  )

  return (
    <main className="auth">
      <button className="icon flip top" onClick={() => setStep('phone')} aria-label={t('back')}><Icon n="back" /></button>
      <h2>{t('codeTitle')}</h2>
      <p className="muted">{t('codeHint', { p: '\u2066' + full + '\u2069' })}</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); verify() }}>
        <input ref={codeRef} id="otp" className="otp" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          aria-label={t('codeTitle')}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) verify(v) }} />
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn big" disabled={code.length !== 6 || busy}>{busy ? '…' : t('verify')}</button>
        <div className="row between">
          <button type="button" className="link" onClick={() => setStep('phone')}>{t('wrongNumber')}</button>
          <button type="button" className="link" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? t('resendIn', { s: wait }) : t('resend')}</button>
        </div>
      </form>
    </main>
  )
}

/** First sign-in: name and photo. Also used from Settings. */
export const ProfileForm = ({ me, onDone, first }: { me: Profile; onDone?: () => void; first?: boolean }) => {
  useLang()
  const [name, setName] = useState(me.name)
  const [bio, setBio] = useState(me.bio)
  const [url, setUrl] = useState(me.avatar_url)
  const [busy, setBusy] = useState(false)
  const pick = async (f?: File) => {
    if (!f) return
    setBusy(true)
    try { setUrl(await uploadAvatar(me.id, await shrink(f, 512))) } catch { /* keep old */ }
    setBusy(false)
  }
  const save = async () => {
    if (!name.trim()) return
    setBusy(true)
    await sb.from('profiles').update({ name: name.trim(), bio: bio.trim(), avatar_url: url }).eq('id', me.id)
    await loadMe()
    setBusy(false)
    onDone?.()
  }
  return (
    <form className="form profile" onSubmit={(e) => { e.preventDefault(); save() }}>
      {first && <><h2>{t('nameTitle')}</h2><p className="muted">{t('nameHint')}</p></>}
      <label className="pic">
        <Avatar name={name} url={url} id={me.id} size={104} />
        <span><Icon n="camera" size={18} /> {t('addPhoto')}</span>
        <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <label className="field">
        <span>{t('yourName')}</span>
        <input id="pname" value={name} maxLength={64} autoFocus={first} onChange={(e) => setName(e.target.value)} />
      </label>
      {!first && (
        <label className="field">
          <span>{t('bio')}</span>
          <input id="pbio" value={bio} maxLength={140} onChange={(e) => setBio(e.target.value)} />
        </label>
      )}
      <button className="btn big" disabled={!name.trim() || busy}>{first ? t('done') : t('save')}</button>
    </form>
  )
}

export const Setup = ({ me }: { me: Profile }) => (
  <main className="auth"><ProfileForm me={me} first /></main>
)
