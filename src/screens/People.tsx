import { useEffect, useRef, useState } from 'react'
import { COUNTRIES, flag, guessCountry, type Country } from '../countries'
import { fmtDay, fmtSeen, fmtTime, LANGS, setLang, t, useLang } from '../i18n'
import { disablePush, enablePush, pushState, refreshPush, type PushState } from '../push'
import { Crop } from './Crop'
import { getTheme, setTheme } from '../theme'
import { bioAvailable, clearLock, disableBio, enableBio, getLock, setAfter, useLockCfg } from '../lock'
import { clearDrafts } from '../drafts'
import { clearMsgCache, dropMsgs } from '../msgcache'
import { clearNicks, nick, setNick } from '../nicks'
import { clearHidden, hideContact, showContact, useHidden } from '../contacts'
import { PinSetup } from './Lock'
import { WALLS, getWall, setWall, setWallPhoto, wallDim, setWallDim, type Wall } from '../wall'
import { handle, loadMe, mediaUrl, sb, seenOk, setBlock, setPhotoVis, TTLS, ttlKey, uploadAvatar, useBlocked, useOnline, type ChatRow, type Member, type Message, type Profile } from '../sb'
import { Avatar, Confirm, CONTACT, fmtSize, Header, Icon, MuteSheet, SwipeRow, toast } from '../ui'
import { ProfileForm } from './Auth'
import { chatName } from './ChatList'

type Found = { id: string; name: string; avatar_url: string | null; phone: string | null; username?: string | null }

/** Phone number box with a country picker that looks a person up. */
const Lookup = ({ onFound, focus = false }: { onFound: (p: Found) => void | Promise<void>; focus?: boolean }) => {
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
          <input id="lookup" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus={focus} value={num} onChange={(e) => { setNum(e.target.value); setMiss(false) }} placeholder="@username · 90 123 4567" />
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
    <div className="chat-m"><b className="ell">{nick(p.id) || p.name || handle(p)}</b>{handle(p) && <small className="muted" dir="ltr">{handle(p)}</small>}</div>
    {right}
  </div>
)

/** People I already have one-to-one chats with. */
const known = (chats: ChatRow[]): Found[] =>
  chats.filter((c) => !c.is_group && c.peer_id).map((c) => ({ id: c.peer_id!, name: c.peer_name || '', avatar_url: c.peer_avatar, phone: c.peer_phone || '' }))

export const NewChat = ({ chats, onBack, onOpen, onGroup }: { chats: ChatRow[]; onBack?: () => void; onOpen: (id: string) => void; onGroup?: () => void }) => {
  useLang()
  const hidden = useHidden()
  const [swiped, setSwiped] = useState<string | null>(null)
  const [askDel, setAskDel] = useState<Found | null>(null)
  const open = async (p: Found) => {
    const { data, error } = await sb.rpc('open_direct', { other: p.id })
    if (error) return toast(t('error'))
    showContact(p.id)
    onOpen(data as string)
  }
  const ppl = known(chats).filter((p) => !hidden.includes(p.id))
  return (
    <section className="panel">
      <Header title={onBack ? t('newChat') : t('contacts')} onBack={onBack} />
      <div className="pad">
        <Lookup onFound={open} focus={!!onBack && matchMedia('(pointer:fine)').matches} />
        {onGroup && <button className="person tap newgroup" onClick={onGroup}><span className="ng-i"><Icon n="group" /></span><b>{t('newGroup')}</b></button>}
        {ppl.length > 0 && <h3>{t('people')}</h3>}
        {ppl.map((p) => (
          <SwipeRow key={p.id} k={p.id} start={[]} open={swiped === p.id ? 'end' : null} onOpen={(side) => setSwiped(side ? p.id : null)}
            end={[{ k: 'del', label: t('del'), icon: 'trash', color: 'var(--sw-red)', run: () => setAskDel(p) }]}
            onTap={() => open(p)} onLong={() => { setSwiped(null); setAskDel(p) }} className="person tap sw">
            <Avatar name={p.name || handle(p)} url={p.avatar_url} id={p.id} size={44} showOnline />
            <div className="chat-m"><b className="ell">{nick(p.id) || p.name || handle(p)}</b>{handle(p) && <small className="muted" dir="ltr">{handle(p)}</small>}</div>
          </SwipeRow>
        ))}
      </div>
      {askDel && <Confirm text={t('delContactConfirm', { name: askDel.name || handle(askDel) })} ok={t('del')} onOk={() => { hideContact(askDel.id); setAskDel(null); toast(t('contactDeleted')) }} onClose={() => setAskDel(null)} />}
    </section>
  )
}

export const NewGroup = ({ chats, onBack, onOpen }: { chats: ChatRow[]; onBack: () => void; onOpen: (id: string) => void }) => {
  useLang()
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState<Found[]>([])
  const [busy, setBusy] = useState(false)
  const hidden = useHidden()
  const ppl = [...picked, ...known(chats).filter((p) => !hidden.includes(p.id) && !picked.some((x) => x.id === p.id))]
  const toggle = (p: Found) => setPicked((xs) => (xs.some((x) => x.id === p.id) ? xs.filter((x) => x.id !== p.id) : [...xs, p]))
  const create = async () => {
    if (!title.trim() || busy) return
    setBusy(true)
    const { data, error } = await sb.rpc('create_group', { t: title.trim(), members: picked.map((p) => p.id) })
    setBusy(false)
    if (error) return toast(t('error'))
    // People who do not allow being added (their privacy setting) were left out.
    const { count } = await sb.from('chat_members').select('user_id', { count: 'exact', head: true }).eq('chat_id', data as string)
    if (count !== null && count < picked.length + 1) toast(t('cantAdd', { n: picked.length + 1 - count }))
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

/** A new channel: a name and an optional description; people join through its link. */
export const NewChannel = ({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) => {
  useLang()
  const [title, setTitle] = useState('')
  const [about, setAbout] = useState('')
  const [busy, setBusy] = useState(false)
  const create = async () => {
    if (!title.trim() || busy) return
    setBusy(true)
    const { data, error } = await sb.rpc('create_channel', { t: title.trim(), d: about.trim() || null })
    setBusy(false)
    if (error) return toast(t('error'))
    onOpen(data as string)
  }
  return (
    <section className="panel">
      <Header title={t('newChannel')} onBack={onBack} right={<button className="btn" disabled={!title.trim() || busy} onClick={create}>{t('create')}</button>} />
      <div className="pad">
        <div className="chan-intro"><span className="ng-i big"><Icon n="megaphone" size={34} /></span><p className="muted">{t('channelHint')}</p></div>
        <label className="field"><span>{t('channelName')}</span>
          <input id="cname" value={title} maxLength={64} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field"><span>{t('channelAbout')}</span>
          <textarea id="cabout" dir="auto" rows={3} value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} /></label>
      </div>
    </section>
  )
}

/** The name I save someone under (only I see it), with their own name under it when it differs. */
const SavedName = ({ me, id, own, tag = 'h2' }: { me: string; id: string; own: string; tag?: 'h2' | 'h3' }) => {
  const saved = nick(id)
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState('')
  const [busy, setBusy] = useState(false)
  const H = tag
  const save = async () => {
    setBusy(true)
    try { await setNick(me, id, v); setEdit(false) } catch { toast(t('error')) }
    setBusy(false)
  }
  return (
    <>
      <H className="nick-h">{saved || own}<button className="icon nick-b" onClick={() => { setV(saved || own); setEdit(true) }} aria-label={t('editName')}><Icon n="edit" size={18} /></button></H>
      {saved && own && saved !== own && <small className="muted" dir="auto">~ {own}</small>}
      {edit && (
        <div className="scrim" onClick={() => setEdit(false)}>
          <form className="dlg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); save() }}>
            <p><b>{t('editName')}</b></p>
            <input id="nick" className="nick-in" dir="auto" value={v} maxLength={64} autoFocus onChange={(e) => setV(e.target.value)} placeholder={own} />
            <p className="muted small">{t('editNameHint', { name: own })}</p>
            <div className="row end">
              {saved && <button type="button" className="btn ghost" disabled={busy} onClick={() => { setV(''); setNick(me, id, '').then(() => setEdit(false), () => toast(t('error'))) }}>{t('resetName')}</button>}
              <button type="button" className="btn ghost" onClick={() => setEdit(false)}>{t('cancel')}</button>
              <button className="btn" disabled={busy}>{t('save')}</button>
            </div>
          </form>
        </div>
      )}
    </>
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
  const [gallery, setGallery] = useState(false)
  const [about, setAbout] = useState('')
  useEffect(() => { sb.from('chats').select('ttl, about').eq('id', chat.id).single().then(({ data }) => { setTtl(data?.ttl ?? null); setAbout(data?.about || '') }) }, [chat.id])
  const saveAbout = async () => { const { error } = await sb.from('chats').update({ about: about.trim() || null }).eq('id', chat.id); if (error) toast(t('error')) }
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
  const role = mine?.role ?? chat.my_role
  const admin = chat.is_group && (role === 'owner' || role === 'admin')
  const peer = chat.is_group ? null : members.find((m) => m.user_id !== me.id)?.profiles
  // Until the members load, use what the chat list already has (no letter -> photo flash).
  const peerPic = peer ? peer.avatar_url : chat.peer_avatar
  const peerOn = useOnline(peer?.id ?? chat.peer_id)
  const isBlocked = useBlocked(peer?.id)
  const [askBlock, setAskBlock] = useState(false)
  const block = (on: boolean) => peer && setBlock(peer.id, on).catch(() => toast(t('error')))

  // Invite link (admins of groups).
  const [invite, setInvite] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (admin || chat.channel) sb.from('chats').select('invite').eq('id', chat.id).single().then(({ data }) => setInvite(data?.invite ?? null))
  }, [admin, chat.id, chat.channel])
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
    const { data, error } = await sb.rpc('add_members', { c: chat.id, members: [p.id] })
    if (error) return toast(t('error'))
    if (data) toast(t('cantAdd', { n: data as number }))
    setAdding(false); load()
  }
  const kick = async (uid: string) => { await sb.from('chat_members').delete().eq('chat_id', chat.id).eq('user_id', uid); load() }
  const [askClear, setAskClear] = useState(false)
  const clear = async () => {
    dropMsgs(chat.id)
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
  if (gallery) return <Gallery chat={chat} me={me} onClose={() => setGallery(false)} />
  return (
    <section className="panel">
      <Header title={chat.channel ? t('channel') : chat.is_group ? t('people') : t('profile')} onBack={onBack} />
      <div className="pad">
        <div className="who">
          {admin ? (<>
            <label className="pic">
              <Avatar name={name} url={chat.avatar_url} id={chat.id} size={104} group />
              <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setRaw(f) }} />
            </label>
            {raw && <Crop file={raw} onDone={photo} onCancel={() => setRaw(null)} />}
          </>) : (
            <button className="avbtn" onClick={() => { const u = chat.is_group ? chat.avatar_url : peerPic; if (u) setBig(u) }} aria-label={t('photo')}>
              <Avatar name={name} url={chat.is_group ? chat.avatar_url : peerPic} id={chat.is_group ? chat.id : peer?.id ?? chat.peer_id} size={104} group={chat.is_group} />
            </button>
          )}
          {admin ? <input className="title-in" value={title} maxLength={64} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} aria-label={t('groupName')} />
            : !chat.is_group && (peer?.id ?? chat.peer_id) ? <SavedName me={me.id} id={(peer?.id ?? chat.peer_id)!} own={peer?.name || chat.peer_name || (chat.peer_phone ? `+${chat.peer_phone}` : '')} />
            : <h2>{name}</h2>}
          <p className="muted">
            {chat.is_group ? t(chat.channel ? 'subscribers' : 'members', { n: members.length }) : peerOn ? <span className="acc">{t('online')}</span> : peer && seenOk(peer) ? fmtSeen(new Date(peer.last_seen)) : ''}
          </p>
        </div>
        {chat.channel && (admin || about) && (
          <div className="card">
            <div className="kv"><small>{t('channelAbout')}</small>
              {admin ? <textarea className="about-in" dir="auto" rows={2} value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} onBlur={saveAbout} />
                : <span dir="auto">{about}</span>}
            </div>
          </div>
        )}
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
          <button className="item" onClick={() => setGallery(true)}><Icon n="camera" /> <span className="mute-t">{t('gallery')}</span></button>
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
        {(admin || chat.channel) && invite !== undefined && (admin || invite) && (
          <div className="card">
            <div className="item"><Icon n="link" /> {t('inviteLink')}</div>
            {invite ? (
              <>
                <p className="linkbox" dir="ltr">{link}</p>
                <div className="row wrap pad-x">
                  <button className="btn" onClick={shareLink}>{t('share')}</button>
                  <button className="btn ghost" onClick={async () => { try { await navigator.clipboard.writeText(link); toast(t('copied')) } catch { /* blocked */ } }}>{t('copy')}</button>
                  {admin && <button className="btn ghost" onClick={() => setLink(true)}>{t('newLink')}</button>}
                  {admin && <button className="btn ghost danger" onClick={() => setLink(false, true)}>{t('linkOff')}</button>}
                </div>
              </>
            ) : <button className="item acc" onClick={() => setLink(false)}><Icon n="plus" /> {t('makeLink')}</button>}
          </div>
        )}
        {chat.is_group && (!chat.channel || admin) && (
          <div className="card">
            {admin && !adding && <button className="item acc" onClick={() => setAdding(true)}><Icon n="plus" /> {t('addMember')}</button>}
            {adding && (
              <>
                <Lookup onFound={add} />
                {known(chats).filter((p) => !members.some((m) => m.user_id === p.id)).map((p) => <Person key={p.id} p={p} onClick={() => add(p)} />)}
              </>
            )}
            {members.map((m) => (
              <Person key={m.user_id} onClick={m.user_id === me.id ? undefined : () => setPerson(m.profiles)} p={{ ...m.profiles, name: m.user_id === me.id ? `${m.profiles.name} (${t('you')})` : nick(m.user_id) || m.profiles.name }}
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
          {chat.is_group && <button className="item danger" onClick={() => setAsk(true)}><Icon n="logout" /> {t(chat.channel ? 'leaveChannel' : 'leaveGroup')}</button>}
        </div>
        {askClear && <Confirm text={t('deleteChatConfirm')} ok={t('del')} onOk={clear} onClose={() => setAskClear(false)} />}
      </div>
      {ask && <Confirm text={t('leaveConfirm')} ok={t(chat.channel ? 'leaveChannel' : 'leaveGroup')} onOk={leave} onClose={() => setAsk(false)} />}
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
      clearLock(); clearDrafts(); clearHidden(); clearMsgCache(); clearNicks()
      await sb.auth.signOut({ scope: 'local' })
    } catch { toast(t('error')) }
  }
  const flip = async () => {
    setPBusy(true)
    try { setPush(push === 'on' ? await disablePush() : await enablePush()) } catch { toast(t('error')) }
    setPBusy(false)
  }
  useEffect(() => { if (push === 'on') refreshPush() }, [lang])
  const priv = async (p: Partial<Profile>) => {
    const { error } = await sb.from('profiles').update(p).eq('id', me.id)
    if (error) return toast(t('error'))
    await loadMe()
  }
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
        <WallCard />
        <LockCard />
        <div className="card">
          <div className="item"><Icon n="lock" /> {t('privacy')}</div>
          <button className="item" role="switch" aria-checked={me.show_seen !== false} onClick={() => priv({ show_seen: me.show_seen === false, ...(me.show_seen !== false ? { last_seen: '2000-01-01T00:00:00Z' } : {}) })}>
            <span className="mute-t">{t('seenOnline')}<small className="muted">{t('seenHint')}</small></span>
            <span className={`tgl${me.show_seen !== false ? ' on' : ''}`} aria-hidden="true" />
          </button>
          <button className="item" role="switch" aria-checked={me.read_receipts !== false} onClick={() => priv({ read_receipts: me.read_receipts === false })}>
            <span className="mute-t">{t('readReceipts')}<small className="muted">{t('receiptsHint')}</small></span>
            <span className={`tgl${me.read_receipts !== false ? ' on' : ''}`} aria-hidden="true" />
          </button>
          <div className="item"><span className="mute-t">{t('photoVis')}</span></div>
          <div className="langs">
            {(['all', 'contacts', 'nobody'] as const).map((x) => (
              <button key={x} className={(me.photo_vis || 'all') === x ? 'on' : ''} onClick={() => setPhotoVis(me, x).catch(() => toast(t('error')))}>
                {t(x === 'all' ? 'pEveryone' : x === 'contacts' ? 'pContacts' : 'pNobody')}
              </button>
            ))}
          </div>
          <div className="item"><span className="mute-t">{t('groupAdd')}</span></div>
          <div className="langs">
            {(['all', 'contacts', 'nobody'] as const).map((x) => (
              <button key={x} className={(me.group_add || 'all') === x ? 'on' : ''} onClick={() => priv({ group_add: x })}>
                {t(x === 'all' ? 'pEveryone' : x === 'contacts' ? 'pContacts' : 'pNobody')}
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
          <a className="item" href={`mailto:${CONTACT}`}><Icon n="mail" /> <span style={{ flex: 1 }}>{t('contactUs')}</span><small className="muted" dir="ltr">{CONTACT}</small></a>
        </div>
        <div className="card">
          <button className="item danger" onClick={() => setAsk(true)}><Icon n="logout" /> {t('logout')}</button>
          <button className="item danger" onClick={() => setDel(true)}><Icon n="trash" /> {t('deleteAccount')}</button>
        </div>
        <p className="muted center small">Nuronchat · Nuronix</p>
      </div>
      {del && <Confirm text={t('deleteAccountConfirm')} ok={t('deleteForGood')} onOk={removeAccount} onClose={() => setDel(false)} />}
      {ask && <Confirm text={t('logoutConfirm')} ok={t('logout')} onOk={async () => { await disablePush(true); clearLock(); clearDrafts(); clearHidden(); clearMsgCache(); clearNicks(); await sb.auth.signOut(); localStorage.removeItem('nuronchat:urls') }} onClose={() => setAsk(false)} />}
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
        {p.id !== me.id ? <SavedName me={me.id} id={p.id} own={p.name || handle(p)} tag="h3" /> : <h3>{p.name || handle(p)}</h3>}
        <p className="muted">{on ? <span className="acc">{t('online')}</span> : seenOk(p) ? fmtSeen(new Date(p.last_seen)) : ''}</p>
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

/** A small square of a photo or video in the gallery. */
const Thumb = ({ m, onOpen }: { m: Message; onOpen: (m: Message, src: string) => void }) => {
  const [src, setSrc] = useState('')
  useEffect(() => { const p = m.kind === 'video' ? m.thumb : m.media_path; if (p) mediaUrl(p).then(setSrc).catch(() => {}) }, [m.id])
  return (
    <button className="g-th" onClick={async () => { try { onOpen(m, await mediaUrl(m.media_path!)) } catch { toast(t('error')) } }} aria-label={t(m.kind === 'video' ? 'video' : 'photo')}>
      {src ? <img src={src} alt="" loading="lazy" /> : <span className="img-ph" />}
      {m.kind === 'video' && <span className="g-play"><Icon n="play" size={18} /></span>}
    </button>
  )
}

/** Everything shared in a chat: photos and videos, links, files. */
export const Gallery = ({ chat, me, onClose }: { chat: ChatRow; me: Profile; onClose: () => void }) => {
  const [tab, setTab] = useState<'media' | 'links' | 'files'>('media')
  const [items, setItems] = useState<Message[] | null>(null)
  const [photo, setPhoto] = useState('')
  const [movie, setMovie] = useState('')
  useEffect(() => {
    let on = true
    setItems(null)
    ;(async () => {
      const { data: mine } = await sb.from('chat_members').select('cleared_at').eq('chat_id', chat.id).eq('user_id', me.id).maybeSingle()
      let q = sb.from('messages').select('*').eq('chat_id', chat.id).eq('deleted', false).gt('created_at', mine?.cleared_at || '1970-01-01T00:00:00Z')
      q = tab === 'media' ? q.in('kind', ['image', 'video']).eq('view_once', false) : tab === 'files' ? q.eq('kind', 'file') : q.eq('kind', 'text').ilike('body', '%http%')
      const { data } = await q.order('created_at', { ascending: false }).limit(300)
      if (on) setItems((data || []) as Message[])
    })()
    return () => { on = false }
  }, [tab, chat.id, me.id])
  const urls = (m: Message) => [...new Set(m.body.match(/https?:\/\/[^\s<]+[^\s<.,:;"')\]!?]/g) || [])]
  return (
    <section className="panel gallery">
      <Header title={t('gallery')} onBack={onClose} />
      <div className="g-tabs">
        {(['media', 'links', 'files'] as const).map((x) => (
          <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>{t(x === 'media' ? 'gMedia' : x === 'links' ? 'gLinks' : 'gFiles')}</button>
        ))}
      </div>
      <div className="g-body">
        {items === null && <div className="spin" />}
        {items?.length === 0 && <p className="muted center pad">{t('nothingHere')}</p>}
        {tab === 'media' && <div className="g-grid">{items?.map((m) => <Thumb key={m.id} m={m} onOpen={(x, src) => (x.kind === 'video' ? setMovie(src) : setPhoto(src))} />)}</div>}
        {tab === 'links' && items?.flatMap((m) => urls(m).map((u) => (
          <a key={m.id + u} className="item g-link" href={u} target="_blank" rel="noopener noreferrer">
            <Icon n="link" />
            <span className="mute-t"><b className="ell" dir="auto">{m.link?.url === u ? m.link.title : u.replace(/^https?:\/\/(www\.)?/, '')}</b>
              <small className="muted ell" dir="ltr">{u}</small></span>
          </a>
        )))}
        {tab === 'files' && items?.map((m) => <FileRow key={m.id} m={m} />)}
      </div>
      {photo && <PhotoView src={photo} onClose={() => setPhoto('')} />}
      {movie && (
        <div className="viewer" onClick={() => setMovie('')}>
          <video src={movie} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
          <button className="icon" aria-label={t('cancel')}><Icon n="close" /></button>
        </div>
      )}
    </section>
  )
}
const FileRow = ({ m }: { m: Message }) => {
  const [src, setSrc] = useState('')
  useEffect(() => { if (m.media_path) mediaUrl(m.media_path).then(setSrc).catch(() => {}) }, [m.id])
  return (
    <a className="item" href={src || undefined} target="_blank" rel="noopener noreferrer" download={m.media_name || undefined}>
      <Icon n="file" />
      <span className="mute-t"><b className="ell">{m.media_name || t('file')}</b><small className="muted" dir="ltr">{m.media_size ? fmtSize(m.media_size) : ''}</small></span>
    </a>
  )
}

/** Settings: chat wallpaper (this device only). Each swatch is painted by the same CSS as the chat. */
const WallCard = () => {
  const [w, setW] = useState<Wall>(getWall)
  const [dim, setDim] = useState(wallDim)
  const pick = useRef<HTMLInputElement>(null)
  const choose = (x: Wall) => {
    if (x === 'photo') { pick.current?.click(); return }
    setWall(x); setW(x)
  }
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try { await setWallPhoto(f); setW('photo') } catch { toast(t('error')) }
  }
  return (
    <div className="card">
      <div className="item"><Icon n="camera" /> {t('wallpaper')}</div>
      <div className="walls" role="radiogroup" aria-label={t('wallpaper')}>
        {WALLS.map((x) => (
          <button key={x} role="radio" aria-checked={w === x} data-wall={x} className={`wsw${w === x ? ' on' : ''}`} onClick={() => choose(x)}
            aria-label={x === 'def' ? t('wallDefault') : x === 'photo' ? t('wallPhoto') : x}>
            <i className="wsw-b" /><i className="wsw-b me" />
            {x === 'photo' && <span className="wsw-l"><Icon n={w === 'photo' ? 'edit' : 'plus'} size={18} /></span>}
            {x === 'def' && <span className="wsw-l">{t('wallDefault')}</span>}
          </button>
        ))}
      </div>
      <input ref={pick} type="file" accept="image/*" hidden onChange={onFile} />
      {w === 'photo' && (
        <button className="item" role="switch" aria-checked={dim} onClick={() => { setWallDim(!dim); setDim(!dim) }}>
          <span className="mute-t">{t('wallDim')}</span>
          <span className={`tgl${dim ? ' on' : ''}`} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

/** Settings: app lock (passcode on this device, optional Face ID / fingerprint, when to lock). */
const LockCard = () => {
  useLockCfg()
  const cfg = getLock()
  const [setup, setSetup] = useState<null | 'new' | 'change'>(null)
  const [bio, setBio] = useState(false)
  useEffect(() => { bioAvailable().then(setBio) }, [])
  const toggleBio = async () => {
    if (cfg?.bio) { disableBio(); return }
    try { if (!(await enableBio())) toast(t('error')) } catch { toast(t('bioFail')) }
  }
  return (
    <div className="card">
      <button className="item" role="switch" aria-checked={!!cfg} onClick={() => (cfg ? clearLock() : setSetup('new'))}>
        <Icon n="lock" />
        <span className="mute-t">{t('appLock')}<small className="muted">{t('appLockHint')}</small></span>
        <span className={`tgl${cfg ? ' on' : ''}`} aria-hidden="true" />
      </button>
      {cfg && (
        <>
          {bio && (
            <button className="item" role="switch" aria-checked={!!cfg.bio} onClick={toggleBio}>
              <Icon n="faceid" /><span className="mute-t">{t('useBio')}</span>
              <span className={`tgl${cfg.bio ? ' on' : ''}`} aria-hidden="true" />
            </button>
          )}
          <div className="item"><Icon n="timer" /> {t('lockAfter')}</div>
          <div className="langs">
            {([0, 60, 900, 3600] as const).map((s) => (
              <button key={s} className={cfg.after === s ? 'on' : ''} onClick={() => setAfter(s)}>
                {t(s === 0 ? 'lockNow' : s === 60 ? 'lock1m' : s === 900 ? 'lock15m' : 'lock1h')}
              </button>
            ))}
          </div>
          <button className="item" onClick={() => setSetup('change')}><Icon n="edit" /> {t('changePin')}</button>
        </>
      )}
      {setup && <PinSetup check={setup === 'change'} onDone={() => { setSetup(null); toast(t('pinSaved')) }} onClose={() => setSetup(null)} />}
    </div>
  )
}
