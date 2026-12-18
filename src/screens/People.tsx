import { useEffect, useState } from 'react'
import { COUNTRIES, flag, guessCountry, type Country } from '../countries'
import { fmtDay, fmtSeen, fmtTime, LANGS, setLang, t, useLang } from '../i18n'
import { disablePush, enablePush, pushState, refreshPush, type PushState } from '../push'
import { Crop } from './Crop'
import { getTheme, setTheme } from '../theme'
import { handle, sb, setBlock, TTLS, ttlKey, uploadAvatar, useBlocked, useOnline, type ChatRow, type Member, type Profile } from '../sb'
import { Avatar, Confirm, Header, Icon, MuteSheet, toast } from '../ui'
import { ProfileForm } from './Auth'
import { chatName } from './ChatList'

type Found = { id: string; name: string; avatar_url: string | null; phone: string | null; username?: string | null }

/** Phone number box with a country picker that looks a person up. */
const Lookup = ({ onFound }: { onFound: (p: Found) => void | Promise<void> }) => {
  const [country, setCountry] = useState<Country>(guessCountry)
  const [num, setNum] = useState('')
  const [busy, setBusy] = useState(false)
  const [miss, setMiss] = useState(false)
  const raw = num.trim()
  const isUser = /[A-Za-z_@]/.test(raw)
  const digits = raw.startsWith('+') ? raw.replace(/\D/g, '') : country.code + raw.replace(/\D/g, '').replace(/^0+/, '')
  const can = isUser ? raw.replace(/^@/, '').length >= 4 : digits.length >= 8
  const find = async () => {
    if (!can) return
    setBusy(true); setMiss(false)
    const { data } = await sb.rpc('find_user', { p: isUser ? '@' + raw.replace(/^@/, '').toLowerCase() : digits })
    const f = (data as Found[] | null)?.[0]
    if (f) { await onFound(f); setNum('') } else setMiss(true)
    setBusy(false)
  }
  return (
    <form className="form lookup" onSubmit={(e) => { e.preventDefault(); find() }}>
      <label className="field">
        <span>{t('findPerson')}</span>
        <div className="phone" dir="ltr">
          {!isUser && (
            <select aria-label={t('country')} value={country.iso} onChange={(e) => setCountry(COUNTRIES.find((c) => c.iso === e.target.value)!)}>
              {COUNTRIES.map((c) => <option key={c.iso} value={c.iso}>{flag(c.iso)} +{c.code}</option>)}
            </select>
          )}
          <input id="lookup" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus value={num} onChange={(e) => { setNum(e.target.value); setMiss(false) }} placeholder="@username · 90 123 4567" />
          <button className="btn" disabled={busy || !can}>{busy ? '…' : t('find')}</button>
        </div>
      </label>
      {miss && <p className="muted">{t('notFound')}</p>}
    </form>
  )
}

const Person = ({ p, right, onClick }: { p: { id: string; name: string; avatar_url: string | null; phone?: string | null; username?: string | null }; right?: React.ReactNode; onClick?: () => void }) => (
  <div className={`person${onClick ? ' tap' : ''}`} onClick={onClick}>
    <Avatar name={p.name || handle(p)} url={p.avatar_url} id={p.id} size={44} showOnline />
    <div className="chat-m"><b className="ell">{p.name || handle(p)}</b>{handle(p) && <small className="muted" dir="ltr">{handle(p)}</small>}</div>
    {right}
  </div>
)

/** People I already have one-to-one chats with. */
const known = (chats: ChatRow[]): Found[] =>
  chats.filter((c) => !c.is_group && c.peer_id).map((c) => ({ id: c.peer_id!, name: c.peer_name || '', avatar_url: c.peer_avatar, phone: c.peer_phone || '' }))

export const NewChat = ({ chats, onBack, onOpen, onGroup }: { chats: ChatRow[]; onBack?: () => void; onOpen: (id: string) => void; onGroup?: () => void }) => {
  useLang()
  const open = async (p: Found) => {
    const { data, error } = await sb.rpc('open_direct', { other: p.id })
    if (error) return toast(t('error'))
    onOpen(data as string)
  }
  const ppl = known(chats)
  return (
    <section className="panel">
      <Header title={onBack ? t('newChat') : t('contacts')} onBack={onBack} />
      <div className="pad">
        <Lookup onFound={open} />
        {onGroup && <button className="person tap newgroup" onClick={onGroup}><span className="ng-i"><Icon n="group" /></span><b>{t('newGroup')}</b></button>}
        {ppl.length > 0 && <h3>{t('people')}</h3>}
        {ppl.map((p) => <Person key={p.id} p={p} onClick={() => open(p)} />)}
      </div>
    </section>
  )
}

export const NewGroup = ({ chats, onBack, onOpen }: { chats: ChatRow[]; onBack: () => void; onOpen: (id: string) => void }) => {
  useLang()
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState<Found[]>([])
  const [busy, setBusy] = useState(false)
  const ppl = [...picked, ...known(chats).filter((p) => !picked.some((x) => x.id === p.id))]
  const toggle = (p: Found) => setPicked((xs) => (xs.some((x) => x.id === p.id) ? xs.filter((x) => x.id !== p.id) : [...xs, p]))
  const create = async () => {
    if (!title.trim() || busy) return
    setBusy(true)
    const { data, error } = await sb.rpc('create_group', { t: title.trim(), members: picked.map((p) => p.id) })
    setBusy(false)
    if (error) return toast(t('error'))
    onOpen(data as string)
  }
  return (
    <section className="panel">
      <Header title={t('newGroup')} onBack={onBack} right={<button className="btn" disabled={!title.trim() || busy} onClick={create}>{t('create')}</button>} />
      <div className="pad">
        <label className="field">
          <span>{t('groupName')}</span>
          <input id="gname" value={title} maxLength={64} autoFocus onChange={(e) => setTitle(e.target.value)} />
        </label>
        <h3>{t('addPeople')}</h3>
        <Lookup onFound={(p) => setPicked((xs) => (xs.some((x) => x.id === p.id) ? xs : [...xs, p]))} />
        {ppl.map((p) => {
          const on = picked.some((x) => x.id === p.id)
          return <Person key={p.id} p={p} onClick={() => toggle(p)} right={<span className={`chk${on ? ' on' : ''}`} role="checkbox" aria-checked={on}>{on && <Icon n="check" size={16} />}</span>} />
        })}
      </div>
    </section>
  )
}

/** Contact or group details. */
export const Info = ({ me, chat, chats, onBack, onLeft, onMessage, onOpen }: { me: Profile; chat: ChatRow; chats: ChatRow[]; onBack: () => void; onLeft: () => void; onMessage: () => void; onOpen: (id: string) => void }) => {
  const [person, setPerson] = useState<Profile | null>(null)
  const [big, setBig] = useState('')
  useLang()
  const [members, setMembers] = useState<Member[]>([])
  const [adding, setAdding] = useState(false)
  const [ask, setAsk] = useState(false)
  const [muted, setMuted] = useState(chat.muted)
  const [until, setUntil] = useState<string | null>(null)
  const [muteAsk, setMuteAsk] = useState(false)
  // Disappearing messages: both people in a direct chat, admins in a group.
  const [ttl, setTtl] = useState<number | null>(null)
  const [ttlAsk, setTtlAsk] = useState(false)
  useEffect(() => { sb.from('chats').select('ttl').eq('id', chat.id).single().then(({ data }) => setTtl(data?.ttl ?? null)) }, [chat.id])
  const pickTtl = async (s: number | null) => {
    setTtlAsk(false)
    if (s === ttl) return
    const { error } = await sb.rpc('set_ttl', { c: chat.id, s })
    if (error) return toast(t('error'))
    setTtl(s)
  }
  useEffect(() => {
    sb.from('chat_members').select('muted, muted_until').eq('chat_id', chat.id).eq('user_id', me.id).maybeSingle().then(({ data }) => {
      if (!data) return
      const on = data.muted && (!data.muted_until || new Date(data.muted_until) > new Date())
      setMuted(on); setUntil(on ? data.muted_until : null)
    })
  }, [chat.id, me.id])
  const [title, setTitle] = useState(chat.title || '')
  const load = () => sb.from('chat_members').select('user_id, role, last_read_at, profiles(*)').eq('chat_id', chat.id)
    .then(({ data }) => data && setMembers(data as unknown as Member[]))
  useEffect(() => { load() }, [chat.id])
  const mine = members.find((m) => m.user_id === me.id)
  const admin = chat.is_group && (mine?.role === 'owner' || mine?.role === 'admin')
  const peer = chat.is_group ? null : members.find((m) => m.user_id !== me.id)?.profiles
  const peerOn = useOnline(peer?.id)
  const isBlocked = useBlocked(peer?.id)
  const [askBlock, setAskBlock] = useState(false)
  const block = (on: boolean) => peer && setBlock(peer.id, on).catch(() => toast(t('error')))

  // Invite link (admins of groups).
  const [invite, setInvite] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (admin) sb.from('chats').select('invite').eq('id', chat.id).single().then(({ data }) => setInvite(data?.invite ?? null))
  }, [admin, chat.id])
  const link = invite ? `${location.origin}${import.meta.env.BASE_URL}?join=${invite}` : ''
  const setLink = async (reset: boolean, off = false) => {
    const { data, error } = await sb.rpc('group_invite', { c: chat.id, reset, off })
    if (error) return toast(t('error'))
    setInvite((data as string | null) ?? null)
  }
  const shareLink = async () => {
    try { if (navigator.share) return await navigator.share({ title: chat.title || 'Nuronchat', url: link }) } catch { return }
    try { await navigator.clipboard.writeText(link); toast(t('copied')) } catch { /* blocked */ }
  }

  const add = async (p: Found) => {
    const { error } = await sb.rpc('add_members', { c: chat.id, members: [p.id] })
    if (error) return toast(t('error'))
    setAdding(false); load()
  }
  const kick = async (uid: string) => { await sb.from('chat_members').delete().eq('chat_id', chat.id).eq('user_id', uid); load() }
  const [askClear, setAskClear] = useState(false)
  const clear = async () => {
    const { error } = await sb.from('chat_members').update({ cleared_at: new Date().toISOString() }).eq('chat_id', chat.id).eq('user_id', me.id)
    if (error) return toast(t('error'))
    onLeft()
  }
  const leave = async () => { await sb.from('chat_members').delete().eq('chat_id', chat.id).eq('user_id', me.id); onLeft() }
  const saveTitle = async () => { if (title.trim() && title !== chat.title) await sb.from('chats').update({ title: title.trim() }).eq('id', chat.id) }
  const [raw, setRaw] = useState<File | null>(null)
  const photo = async (b: Blob) => {
    setRaw(null)
    try {
      const url = await uploadAvatar(me.id, b)
      await sb.from('chats').update({ avatar_url: url }).eq('id', chat.id)
    } catch { toast(t('error')) }
  }

  const name = chatName(chat)
  return (
    <section className="panel">
      <Header title={chat.is_group ? t('people') : t('profile')} onBack={onBack} />
      <div className="pad">
        <div className="who">
          {admin ? (<>
            <label className="pic">
              <Avatar name={name} url={chat.avatar_url} id={chat.id} size={104} group />
              <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setRaw(f) }} />
            </label>
            {raw && <Crop file={raw} onDone={photo} onCancel={() => setRaw(null)} />}
          </>) : (
            <button className="avbtn" onClick={() => { const u = chat.is_group ? chat.avatar_url : peer?.avatar_url; if (u) setBig(u) }} aria-label={t('photo')}>
              <Avatar name={name} url={chat.is_group ? chat.avatar_url : peer?.avatar_url} id={chat.is_group ? chat.id : peer?.id} size={104} group={chat.is_group} />
            </button>
          )}
          {admin ? <input className="title-in" value={title} maxLength={64} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} aria-label={t('groupName')} /> : <h2>{name}</h2>}
          <p className="muted">
            {chat.is_group ? t('members', { n: members.length }) : peerOn ? <span className="acc">{t('online')}</span> : peer ? fmtSeen(new Date(peer.last_seen)) : ''}
          </p>
        </div>
        {peer && (
          <div className="card">
            {peer.username && <div className="kv"><small>{t('username')}</small><b dir="ltr">@{peer.username}</b></div>}
            {peer.phone && <div className="kv"><small>{t('phone')}</small><b dir="ltr">+{peer.phone}</b></div>}
            {peer.bio && <div className="kv"><small>{t('bio')}</small><span dir="auto">{peer.bio}</span></div>}
          </div>
        )}
        <div className="card">
          {!chat.is_group && <button className="item" onClick={onMessage}><Icon n="send" /> {t('message')}</button>}
          <button className="item" onClick={() => setMuteAsk(true)}>
            <Icon n={muted ? 'bellOff' : 'bell'} />
            <span className="mute-t">{t('mute')}<small className="muted">{muted ? (until ? t('mutedUntil', { d: `${fmtDay(new Date(until))} ${fmtTime(new Date(until))}` }) : t('mutedOn')) : ''}</small></span>
            <span className={`tgl${muted ? ' on' : ''}`} aria-hidden="true" />
          </button>
          {(!chat.is_group || admin) && (
            <button className="item" onClick={() => setTtlAsk(true)}>
              <Icon n="timer" />
              <span className="mute-t">{t('ttl')}<small className="muted">{ttl ? t(ttlKey(ttl)) : t('ttlOff')}</small></span>
            </button>
          )}
          {ttlAsk && (
            <div className="scrim" onClick={() => setTtlAsk(false)}>
              <div className="dlg mutes" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                <h3>{t('ttl')}</h3>
                <p className="muted small">{t('ttlHint', { d: t(ttlKey(ttl || 86400)) })}</p>
                {[null, ...TTLS].map((s) => (
                  <button key={s ?? 0} className="item" role="radio" aria-checked={ttl === s} onClick={() => pickTtl(s)}>
                    <span className="mute-t">{s ? t(ttlKey(s)) : t('ttlOff')}</span>
                    {ttl === s && <Icon n="check" />}
                  </button>
                ))}
                <div className="row end"><button className="btn ghost" onClick={() => setTtlAsk(false)}>{t('cancel')}</button></div>
              </div>
            </div>
          )}
          {muteAsk && <MuteSheet chat={chat.id} uid={me.id} muted={muted} onClose={() => setMuteAsk(false)}
            onDone={(u) => { setMuted(u !== false); setUntil(u ? u.toISOString() : null) }} />}
        </div>
        {admin && invite !== undefined && (
          <div className="card">
            <div className="item"><Icon n="link" /> {t('inviteLink')}</div>
            {invite ? (
              <>
                <p className="linkbox" dir="ltr">{link}</p>
                <div className="row wrap pad-x">
                  <button className="btn" onClick={shareLink}>{t('share')}</button>
                  <button className="btn ghost" onClick={async () => { try { await navigator.clipboard.writeText(link); toast(t('copied')) } catch { /* blocked */ } }}>{t('copy')}</button>
                  <button className="btn ghost" onClick={() => setLink(true)}>{t('newLink')}</button>
                  <button className="btn ghost danger" onClick={() => setLink(false, true)}>{t('linkOff')}</button>
                </div>
              </>
            ) : <button className="item acc" onClick={() => setLink(false)}><Icon n="plus" /> {t('makeLink')}</button>}
          </div>
        )}
        {chat.is_group && (
          <div className="card">
            {admin && !adding && <button className="item acc" onClick={() => setAdding(true)}><Icon n="plus" /> {t('addMember')}</button>}
            {adding && (
              <>
                <Lookup onFound={add} />
                {known(chats).filter((p) => !members.some((m) => m.user_id === p.id)).map((p) => <Person key={p.id} p={p} onClick={() => add(p)} />)}
              </>
            )}
            {members.map((m) => (
              <Person key={m.user_id} onClick={m.user_id === me.id ? undefined : () => setPerson(m.profiles)} p={{ ...m.profiles, name: m.user_id === me.id ? `${m.profiles.name} (${t('you')})` : m.profiles.name }}
                right={<>
                  {m.role !== 'member' && <small className="acc">{t(m.role as 'owner' | 'admin')}</small>}
                  {mine?.role === 'owner' && m.user_id !== me.id && (
                    <button className="link small" onClick={async (e) => {
                      e.stopPropagation()
                      const { error } = await sb.rpc('set_role', { c: chat.id, u: m.user_id, r: m.role === 'admin' ? 'member' : 'admin' })
                      if (error) toast(t('error')); else load()
                    }}>{m.role === 'admin' ? t('removeAdmin') : t('makeAdmin')}</button>
                  )}
                  {admin && m.user_id !== me.id && m.role !== 'owner' && <button className="icon" onClick={(e) => { e.stopPropagation(); kick(m.user_id) }} aria-label={t('remove')}><Icon n="close" size={18} /></button>}
                </>} />
            ))}
          </div>
        )}
        {peer && (
          <div className="card">
            <button className="item danger" onClick={() => (isBlocked ? block(false) : setAskBlock(true))}>
              <Icon n={isBlocked ? 'check' : 'close'} /> {isBlocked ? t('unblock') : t('block')}
            </button>
          </div>
        )}
        {askBlock && peer && <Confirm text={t('blockConfirm', { n: peer.name || handle(peer) })} ok={t('block')} onOk={() => block(true)} onClose={() => setAskBlock(false)} />}
        <div className="card">
          <button className="item danger" onClick={() => setAskClear(true)}><Icon n="trash" /> {t('deleteChat')}</button>
          {chat.is_group && <button className="item danger" onClick={() => setAsk(true)}><Icon n="logout" /> {t('leaveGroup')}</button>}
        </div>
        {askClear && <Confirm text={t('deleteChatConfirm')} ok={t('del')} onOk={clear} onClose={() => setAskClear(false)} />}
      </div>
      {ask && <Confirm text={t('leaveConfirm')} ok={t('leaveGroup')} onOk={leave} onClose={() => setAsk(false)} />}
      {person && <ProfileSheet p={person} me={me} onClose={() => setPerson(null)} onOpen={onOpen} />}
      {big && <PhotoView src={big} onClose={() => setBig('')} />}
    </section>
  )
}

/** My personal link: anyone who opens it starts a chat with me. */
export const myLink = (u: string) => `${location.origin}${location.pathname}?u=${u}`
const MyLink = ({ u }: { u: string }) => {
  const link = myLink(u)
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Nuronchat', url: link })
      else { await navigator.clipboard.writeText(link); toast(t('copied')) }
    } catch { /* cancelled */ }
  }
  return (
    <div className="card">
      <div className="item"><Icon n="link" /> {t('myLink')}</div>
      <div className="linkbox" dir="ltr">{link}</div>
      <div className="row end pad-x">
        <button className="link small" onClick={async () => { try { await navigator.clipboard.writeText(link); toast(t('copied')) } catch { /* blocked */ } }}>{t('copy')}</button>
        <button className="link small" onClick={share}>{t('share')}</button>
      </div>
    </div>
  )
}

export const Settings = ({ me, onBack }: { me: Profile; onBack?: () => void }) => {
  const lang = useLang()
  const [ask, setAsk] = useState(false)
  const [push, setPush] = useState<PushState>(pushState)
  const [pBusy, setPBusy] = useState(false)
  const [theme, setTh] = useState(getTheme)
  const [del, setDel] = useState(false)
  // Photos first (only the owner may remove them), then the account itself; the session ends with it.
  const removeAccount = async () => {
    setDel(false)
    try {
      const { data: files } = await sb.storage.from('avatars').list(me.id, { limit: 1000 })
      if (files?.length) await sb.storage.from('avatars').remove(files.map((f) => `${me.id}/${f.name}`))
      await disablePush(true)
      const { error } = await sb.rpc('delete_my_account')
      if (error) throw error
      localStorage.removeItem('nuronchat:urls')
      await sb.auth.signOut({ scope: 'local' })
    } catch { toast(t('error')) }
  }
  const flip = async () => {
    setPBusy(true)
    try { setPush(push === 'on' ? await disablePush() : await enablePush()) } catch { toast(t('error')) }
    setPBusy(false)
  }
  useEffect(() => { if (push === 'on') refreshPush() }, [lang])
  return (
    <section className="panel">
      <Header title={t('settings')} onBack={onBack} />
      <div className="pad">
        <ProfileForm me={me} onDone={() => toast('✓')} />
        {me.phone && <p className="muted center" dir="ltr">+{me.phone}</p>}
        {me.username && <MyLink u={me.username} />}
        <div className="card">
          <div className="item"><Icon n="globe" /> {t('language')}</div>
          <div className="langs">
            {LANGS.map((l) => <button key={l.id} className={lang === l.id ? 'on' : ''} onClick={() => setLang(l.id)}>{l.name}</button>)}
          </div>
        </div>
        <div className="card">
          <div className="item"><Icon n="moon" /> {t('theme')}</div>
          <div className="langs">
            {(['auto', 'light', 'dark'] as const).map((x) => (
              <button key={x} className={theme === x ? 'on' : ''} onClick={() => { setTheme(x); setTh(x) }}>
                {t(x === 'auto' ? 'themeAuto' : x === 'light' ? 'themeLight' : 'themeDark')}
              </button>
            ))}
          </div>
        </div>
        <div className="card">
          <button className="item" onClick={flip} disabled={pBusy || push === 'denied' || push === 'unsupported' || push === 'ios'} role="switch" aria-checked={push === 'on'}>
            <Icon n={push === 'on' ? 'bell' : 'bellOff'} /> <span style={{ flex: 1 }}>{t('notif')}</span>
            <span className={`tgl${push === 'on' ? ' on' : ''}`} aria-hidden="true" />
          </button>
          {push === 'denied' && <p className="muted small pad-x">{t('notifBlocked')}</p>}
          {push === 'ios' && <p className="muted small pad-x">{t('notifIos')}</p>}
        </div>
        <div className="card">
          <button className="item danger" onClick={() => setAsk(true)}><Icon n="logout" /> {t('logout')}</button>
          <button className="item danger" onClick={() => setDel(true)}><Icon n="trash" /> {t('deleteAccount')}</button>
        </div>
        <p className="muted center small">Nuronchat · Nuronix</p>
      </div>
      {del && <Confirm text={t('deleteAccountConfirm')} ok={t('deleteForGood')} onOk={removeAccount} onClose={() => setDel(false)} />}
      {ask && <Confirm text={t('logoutConfirm')} ok={t('logout')} onOk={async () => { await disablePush(true); await sb.auth.signOut(); localStorage.removeItem('nuronchat:urls') }} onClose={() => setAsk(false)} />}
    </section>
  )
}

/** A photo shown full screen; a tap anywhere closes it. */
export const PhotoView = ({ src, onClose }: { src: string; onClose: () => void }) => (
  <div className="viewer" onClick={(e) => { e.stopPropagation(); onClose() }}>
    <img src={src} alt="" />
    <button className="icon" aria-label={t('cancel')}><Icon n="close" /></button>
  </div>
)

/** Someone's profile in a small window: photo (tap for full size), name, number, about, and a button to message them. */
export const ProfileSheet = ({ p, me, onClose, onOpen }: { p: Profile; me: Profile; onClose: () => void; onOpen: (id: string) => void }) => {
  useLang()
  const on = useOnline(p.id)
  const [big, setBig] = useState(false)
  const [busy, setBusy] = useState(false)
  const message = async () => {
    setBusy(true)
    const { data, error } = await sb.rpc('open_direct', { other: p.id })
    setBusy(false)
    if (error) return toast(t('error'))
    onClose(); onOpen(data as string)
  }
  return (
    <div className="scrim" onClick={onClose}>
      <div className="dlg join" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="avbtn" onClick={() => p.avatar_url && setBig(true)} aria-label={t('photo')}><Avatar name={p.name || handle(p)} url={p.avatar_url} id={p.id} size={96} /></button>
        <h3>{p.name || handle(p)}</h3>
        <p className="muted">{on ? <span className="acc">{t('online')}</span> : fmtSeen(new Date(p.last_seen))}</p>
        {p.username && <p dir="ltr">@{p.username}</p>}
        {p.phone && <p dir="ltr">+{p.phone}</p>}
        {p.bio && <p dir="auto" className="muted">{p.bio}</p>}
        <div className="row end">
          <button className="btn ghost" onClick={onClose}>{t('cancel')}</button>
          {p.id !== me.id && <button className="btn" disabled={busy} onClick={message}>{t('message')}</button>}
        </div>
      </div>
      {big && p.avatar_url && <PhotoView src={p.avatar_url} onClose={() => setBig(false)} />}
    </div>
  )
}
