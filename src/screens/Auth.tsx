import { useEffect, useRef, useState } from 'react'
import { COUNTRIES, flag, guessCountry, type Country } from '../countries'
import { LANGS, setLang, t, useLang } from '../i18n'
import { Crop } from './Crop'

// Phone sign-in is for the test numbers only (no SMS provider yet): open the app once with ?phone to show it.
if (new URLSearchParams(location.search).has('phone')) localStorage.setItem('nuronchat:phone', '1')
const PHONE = localStorage.getItem('nuronchat:phone') === '1'
import { configured, avatarFields, loadMe, sb, uploadAvatar, USERNAME, type Profile } from '../sb'
import { Avatar, CONTACT, Icon, Logo } from '../ui'

const cleanUser = (v: string) => v.replace(/[^A-Za-z0-9_@]/g, '').toLowerCase()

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
  const [step, setStep] = useState<'hi' | 'email' | 'phone' | 'code'>('hi')
  const [by, setBy] = useState<'email' | 'phone'>('email')
  const [email, setEmail] = useState('')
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
  const mail = email.trim().toLowerCase()
  const okMail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)

  useEffect(() => { if (wait > 0) { const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id) } }, [wait])

  const send = async (how = by) => {
    if ((how === 'email' ? !okMail : !ok) || busy) return
    setBusy(true); setErr('')
    const { error } = how === 'email'
      ? await sb.auth.signInWithOtp({ email: mail, options: { shouldCreateUser: true } })
      : await sb.auth.signInWithOtp({ phone: full })
    setBusy(false)
    if (error) return setErr(t(how === 'email' ? 'emailFail' : 'smsFail'))
    setBy(how); setStep('code'); setCode(''); setWait(60)
    setTimeout(() => codeRef.current?.focus(), 50)
  }
  // SMS codes have 6 digits; email codes 6 to 10 (8 by default in Supabase).
  const len = by === 'email' ? 8 : 6
  const verify = async (c = code) => {
    if (c.length < 6 || busy) return
    setBusy(true); setErr('')
    const { error } = by === 'email'
      ? await sb.auth.verifyOtp({ email: mail, token: c, type: 'email' })
      : await sb.auth.verifyOtp({ phone: full, token: c, type: 'sms' })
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
      <button className="btn big" disabled={!configured} onClick={() => setStep('email')}>{t('start')}</button>
      <a className="hero-mail" href={`mailto:${CONTACT}`}>{t('contactUs')}: <span dir="ltr">{CONTACT}</span></a>
    </main>
  )

  if (step === 'email') return (
    <main className="auth">
      <button className="icon flip top" onClick={() => setStep('hi')} aria-label={t('back')}><Icon n="back" /></button>
      <h2>{t('emailTitle')}</h2>
      <p className="muted">{t('emailHint')}</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); send('email') }}>
        <label className="field">
          <span>{t('email')}</span>
          <input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" dir="ltr" autoFocus value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn big" disabled={!okMail || busy}>{busy ? '…' : t('next')}</button>
        {PHONE && <button type="button" className="link" onClick={() => { setErr(''); setStep('phone') }}>{t('usePhone')}</button>}
      </form>
    </main>
  )

  if (step === 'phone') return (
    <main className="auth">
      <button className="icon flip top" onClick={() => setStep('email')} aria-label={t('back')}><Icon n="back" /></button>
      <h2>{t('phoneTitle')}</h2>
      <p className="muted">{t('phoneHint')}</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); send('phone') }}>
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
      <button className="icon flip top" onClick={() => setStep(by)} aria-label={t('back')}><Icon n="back" /></button>
      <h2>{t('codeTitle')}</h2>
      <p className="muted">{t(by === 'email' ? 'codeHintEmail' : 'codeHint', { p: '\u2066' + (by === 'email' ? mail : full) + '\u2069' })}</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); verify() }}>
        <input ref={codeRef} id="otp" className="otp" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={by === 'email' ? 10 : 6} value={code}
          aria-label={t('codeTitle')}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, by === 'email' ? 10 : 6); setCode(v); if (v.length === len) verify(v) }} />
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn big" disabled={code.length < 6 || busy}>{busy ? '…' : t('verify')}</button>
        <div className="row between">
          <button type="button" className="link" onClick={() => setStep(by)}>{t(by === 'email' ? 'wrongEmail' : 'wrongNumber')}</button>
          <button type="button" className="link" disabled={wait > 0 || busy} onClick={() => send()}>{wait > 0 ? t('resendIn', { s: wait }) : t('resend')}</button>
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
  const [user, setUser] = useState(me.username || '')
  const composing = useRef(false)
  const [uErr, setUErr] = useState('')
  const [busy, setBusy] = useState(false)
  const uname = user.trim().replace(/^@/, '').toLowerCase()
  const uOk = USERNAME.test(uname)
  const [raw, setRaw] = useState<File | null>(null)
  const pick = async (b: Blob) => {
    setRaw(null); setBusy(true)
    try { setUrl(await uploadAvatar(me.id, b)) } catch { /* keep old */ }
    setBusy(false)
  }
  const save = async () => {
    if (!name.trim() || !uOk) return
    setBusy(true); setUErr('')
    const { error } = await sb.from('profiles').update({ name: name.trim(), bio: bio.trim(), ...(await avatarFields(me, url)), username: uname }).eq('id', me.id)
    if (error) { setBusy(false); setUErr(t(error.code === '23505' ? 'userTaken' : 'error')); return }
    await loadMe()
    setBusy(false)
    onDone?.()
  }
  return (
    <form className="form profile" onSubmit={(e) => { e.preventDefault(); save() }}>
      {first && <><h2>{t('nameTitle')}</h2><p className="muted">{t('nameHint')}</p></>}
      <label className="pic">
        <Avatar name={name} url={url} id={me.id} size={104} />
        <span><Icon n="camera" size={18} /> {t(url ? 'changePhoto' : 'addPhoto')}</span>
        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setRaw(f) }} />
      </label>
      {raw && <Crop file={raw} onDone={pick} onCancel={() => setRaw(null)} />}
      <label className="field">
        <span>{t('yourName')}</span>
        <input id="pname" value={name} maxLength={64} autoFocus={first} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('username')}</span>
        <div className="phone" dir="ltr">
          <b>@</b>
          {/* Android keyboards (Gboard) build a word while you type; rewriting the value in the middle of that made
              them type the word again (aaa -> aaaaaaaaaa). So the text is cleaned only once the word is finished. */}
          <input id="puser" value={user} maxLength={33} autoCapitalize="none" autoCorrect="off" spellCheck={false}
            autoComplete="off" inputMode="email" enterKeyHint="done"
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={(e) => { composing.current = false; setUser(cleanUser(e.currentTarget.value)) }}
            onChange={(e) => { const v = e.target.value; setUser(composing.current || (e.nativeEvent as InputEvent).isComposing ? v : cleanUser(v)); setUErr('') }}
            onBlur={(e) => setUser(cleanUser(e.currentTarget.value))} placeholder="alex_99" />
        </div>
        <small className={uErr || (user && !uOk) ? 'err' : 'muted'}>{uErr || (user && !uOk ? t('userBad') : t('usernameHint'))}</small>
      </label>
      {!first && (
        <label className="field">
          <span>{t('bio')}</span>
          <input id="pbio" value={bio} maxLength={140} onChange={(e) => setBio(e.target.value)} />
        </label>
      )}
      <button className="btn big" disabled={!name.trim() || !uOk || busy}>{first ? t('done') : t('save')}</button>
    </form>
  )
}

export const Setup = ({ me }: { me: Profile }) => (
  <main className="auth"><ProfileForm me={me} first /></main>
)
