import { nick } from '../nicks'
import { dropMsgs } from '../msgcache'
import { callText } from '../call'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fmtShort, t, useLang } from '../i18n'
import { enablePush, pushState } from '../push'
import { useDrafts } from '../drafts'
import { sb, sysKey, ttlKey, type ChatRow, type Profile } from '../sb'
import { around, Avatar, Confirm, Hi, Icon, MuteSheet, SwipeRow, Ticks, toast, useFlip, type SwipeAct } from '../ui'

type Found = { id: string; chat_id: string; sender_id: string | null; kind: string; body: string; media_name: string | null; created_at: string }

export const chatName = (c: ChatRow) => (c.is_group ? c.title || '' : !c.peer_id ? t('deletedAccount') : nick(c.peer_id) || c.peer_name || (c.peer_phone ? `+${c.peer_phone}` : '…'))

/** All my chats, kept fresh by realtime events. */
export const useChats = (uid: string) => {
  const [chats, setChats] = useState<ChatRow[] | null>(null)
  const timer = useRef(0)
  const seq = useRef(0)
  // Several loads can overlap (realtime, focus, after opening a chat): only the newest answer counts.
  const load = useCallback(async () => {
    const n = ++seq.current
    const { data } = await sb.rpc('my_chats')
    if (data && n === seq.current) setChats(data as ChatRow[])
  }, [])
  const soon = useCallback(() => { clearTimeout(timer.current); timer.current = window.setTimeout(load, 250) }, [load])
  useEffect(() => {
    load()
    const ch = sb.channel(`list:${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, soon)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_members' }, soon)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chats' }, soon)
      .subscribe()
    const vis = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('online', load)
    return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', load) }
  }, [uid, load, soon])
  return { chats, reload: load, setChats }
}

const preview = (c: ChatRow, me: string) => {
  if (c.last_deleted) return t('deleted')
  if (c.last_kind === 'system') {
    const b = c.last_body || ''
    return t(c.channel && b === 'created' ? 'sysChanCreated' : sysKey(b), { n: '', d: b.startsWith('ttl:') && b !== 'ttl:0' ? t(ttlKey(Number(b.slice(4)))) : '' }).trim()
  }
  if (c.last_kind === 'location') return `📍 ${t('location')}`
  if (c.last_kind === 'poll') return `📊 ${c.last_body || ''}`
  if (c.last_kind === 'image') return `${t('photo')}${c.last_body ? ': ' + c.last_body : ''}`
  if (c.last_kind === 'video') return `🎬 ${t('video')}${c.last_body ? ': ' + c.last_body : ''}`
  if (c.last_kind === 'voice') return `🎤 ${t('voice')}`
  if (c.last_kind === 'call') return `📞 ${callText(c.last_body || '', c.last_sender === me, false)}`
  if (c.last_kind === 'file') return `${t('file')}: ${c.last_body}`
  const s = c.last_body || ''
  return c.last_sender === me && c.is_group && !c.channel ? `${t('you')}: ${s}` : s
}

export const ChatList = ({ me, chats: server, active, onOpen, onNew, onGroup, onChannel, onSettings }: {
  me: Profile; chats: ChatRow[] | null; active: string | null
  onOpen: (id: string, at?: string) => void; onNew: () => void; onGroup: () => void; onChannel: () => void; onSettings: () => void
}) => {
  useLang()
  const drafts = useDrafts()
  const [q, setQ] = useState('')
  const [menu, setMenu] = useState(false)
  // Long press (or right click) on a chat: pin, archive, mark unread, mute.
  const [sheet, setSheet] = useState<ChatRow | null>(null)
  const [muteChat, setMuteChat] = useState<ChatRow | null>(null)
  const [showArch, setShowArch] = useState(false)
  // A row slid open to show its actions (one at a time), a chat waiting for 'delete?', the filter chips.
  const [swiped, setSwiped] = useState<{ id: string; side: 'start' | 'end' } | null>(null)
  const [askDel, setAskDel] = useState<ChatRow | null>(null)
  const [filter, setFilter] = useState<'all' | 'unread' | 'fav' | 'groups'>('all')
  // My own changes (pin, archive, unread) show at once; the server's copy takes over once it has them.
  const [over, setOver] = useState<Record<string, Partial<ChatRow>>>({})
  useEffect(() => {
    if (!server) return
    setOver((o) => {
      const keep = Object.fromEntries(Object.entries(o).filter(([id, p]) => {
        const c = server.find((x) => x.id === id)
        return c && Object.entries(p).some(([k, v]) => (c as Record<string, unknown>)[k] !== v && !(k === 'pinned_at' && !!v === !!c.pinned_at))
      }))
      return Object.keys(keep).length === Object.keys(o).length ? o : keep
    })
  }, [server])
  const chats = useMemo(() => server && server.map((c) => (over[c.id] ? { ...c, ...over[c.id] } : c)).filter((c) => !(c as { gone?: boolean }).gone), [server, over])
  const setMine = async (c: ChatRow, p: Record<string, unknown>, show: Partial<ChatRow> = p as Partial<ChatRow>) => {
    setSheet(null)
    setOver((o) => ({ ...o, [c.id]: { ...o[c.id], ...show } }))
    const { error } = await sb.from('chat_members').update(p).eq('chat_id', c.id).eq('user_id', me.id)
    if (error) { toast(t('error')); setOver((o) => { const n = { ...o }; delete n[c.id]; return n }) }
  }
  const delChat = async (c: ChatRow) => {
    setOver((o) => ({ ...o, [c.id]: { ...o[c.id], gone: true } as Partial<ChatRow> }))
    dropMsgs(c.id)
    const { error } = await sb.from('chat_members').update({ cleared_at: new Date().toISOString() }).eq('chat_id', c.id).eq('user_id', me.id)
    if (error) { toast(t('error')); setOver((o) => { const n = { ...o }; delete n[c.id]; return n }) }
  }
  const markRead = async (c: ChatRow) => {
    setSheet(null)
    const now = new Date().toISOString()
    await sb.from('read_marks').upsert({ chat_id: c.id, user_id: me.id, at: now })
    await setMine(c, c.is_group || me.read_receipts !== false ? { last_read_at: now, marked_unread: false } : { marked_unread: false }, { marked_unread: false, unread: 0 })
  }
  const [ask, setAsk] = useState(() => {
    try { if (localStorage.getItem('nuronchat:pushAsk')) return false } catch { /* storage off */ }
    const s = pushState()
    return s === 'default' || s === 'ios'
  })
  const later = () => { setAsk(false); try { localStorage.setItem('nuronchat:pushAsk', '1') } catch { /* storage off */ } }
  const ios = ask && pushState() === 'ios'
  // Messages matching the search box, across all my chats.
  const [found, setFound] = useState<Found[]>([])
  useEffect(() => {
    const s = q.trim()
    if (s.length < 2) { setFound([]); return }
    const id = setTimeout(() => sb.rpc('search_messages', { q: s }).then(({ data }) => setFound((data as Found[]) || [])), 300)
    return () => clearTimeout(id)
  }, [q])
  const byChat = new Map((chats || []).map((c) => [c.id, c]))
  const matches = (chats || []).filter((c) => !q || chatName(c).toLowerCase().includes(q.toLowerCase()) || (c.peer_phone || '').includes(q.replace(/\D/g, '') || '¤'))
  // Searching looks everywhere; otherwise archived chats sit in their own list. Pinned chats come first.
  const arch = (chats || []).filter((c) => c.archived)
  const inView = (q ? matches : matches.filter((c) => !!c.archived === showArch))
    .filter((c) => q || showArch || filter === 'all' || (filter === 'groups' ? c.is_group : filter === 'fav' ? c.favorite || c.id === active : c.unread > 0 || !!c.marked_unread || c.id === active))
  const list = [...inView.filter((c) => c.pinned_at).sort((a, b) => b.pinned_at!.localeCompare(a.pinned_at!)), ...inView.filter((c) => !c.pinned_at)]
  useEffect(() => { if (showArch && !arch.length) setShowArch(false) }, [showArch, arch.length])
  // Pinning, archiving and new messages move chats: they glide to their new place.
  const rowsRef = useRef<HTMLDivElement>(null)
  useFlip(rowsRef, list.map((c) => c.id).join() + (showArch ? '/a' : '') + q + filter, (showArch ? 'a' : 'c') + q + filter)
  return (
    <section className="list">
      <header className="bar">
        <button className="icon me" onClick={onSettings} aria-label={t('settings')}><Avatar name={me.name} url={me.avatar_url} id={me.id} size={34} /></button>
        <div className="bar-t"><b className="brand">{t('chats')}</b></div>
        <button className="icon" onClick={onGroup} aria-label={t('newGroup')}><Icon n="group" /></button>
      </header>
      <label className="search">
        <Icon n="search" size={18} />
        <input id="q" type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {!q && !showArch && (
        <div className="fchips" role="tablist">
          {(['all', 'unread', 'fav', 'groups'] as const).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {t(f === 'all' ? 'fAll' : f === 'unread' ? 'fUnread' : f === 'fav' ? 'fFav' : 'fGroups')}
            </button>
          ))}
        </div>
      )}
      {ask && (
        <div className="banner">
          <Icon n="bell" />
          <p><b>{t('notifOn')}</b><br /><small>{ios ? t('notifIos') : t('notifHint')}</small></p>
          <div className="banner-b">
            {!ios && <button className="btn" onClick={() => enablePush().then(later, later)}>{t('on')}</button>}
            <button className="link" onClick={later}>{t('later')}</button>
          </div>
        </div>
      )}
      <div className="rows" ref={rowsRef} onScroll={() => swiped && setSwiped(null)}>
        {chats === null && [0, 1, 2, 3].map((i) => <div key={i} className="chat sk"><span className="av" /><div><i /><i /></div></div>)}
        {chats?.length === 0 && (
          <div className="empty">
            <Icon n="send" size={40} />
            <b>{t('noChats')}</b>
            <p>{t('noChatsHint')}</p>
            <button className="btn" onClick={onNew}>{t('newChat')}</button>
          </div>
        )}
        {!q && (showArch || (arch.length > 0 && filter === 'all')) && (
          <button data-k="arch" className="chat arch-row" onClick={() => setShowArch(!showArch)}>
            <span className="arch-i"><Icon n={showArch ? 'back' : 'archive'} size={22} /></span>
            <div className="chat-m"><div className="row between"><b className="ell">{t('archived')}</b>
              {!showArch && <small>{arch.length}</small>}</div></div>
          </button>
        )}
        {list.map((c) => {
          const mine = c.last_sender === me.id && c.last_kind !== 'system'
          const read = me.read_receipts !== false && !!c.peer_read_at && c.peer_read_at >= c.last_message_at
          const unreadNow = c.unread > 0 || !!c.marked_unread
          const startActs: SwipeAct[] = [
            { k: 'read', label: t(unreadNow ? 'sRead' : 'sUnread'), icon: unreadNow ? 'check' : 'chat', color: 'var(--sw-blue)', run: () => (unreadNow ? markRead(c) : setMine(c, { marked_unread: true })) },
            ...(c.archived ? [] : [{ k: 'pin', label: t(c.pinned_at ? 'sUnpin' : 'sPin'), icon: 'pin' as const, color: 'var(--sw-grey)', run: () => setMine(c, { pinned_at: c.pinned_at ? null : new Date().toISOString() }) }]),
          ]
          const endActs: SwipeAct[] = [
            { k: 'more', label: t('sMore'), icon: 'more', color: 'var(--sw-grey)', run: () => setSheet(c) },
            { k: 'del', label: t('del'), icon: 'trash', color: 'var(--sw-red)', run: () => setAskDel(c) },
            { k: 'arch', label: t(c.archived ? 'unarchive' : 'archive'), icon: 'archive', color: 'var(--sw-green)', run: () => setMine(c, c.archived ? { archived: false } : { archived: true, pinned_at: null }) },
          ]
          return (
            <SwipeRow key={c.id} k={c.id} start={startActs} end={endActs} open={swiped?.id === c.id ? swiped.side : null}
              onOpen={(side) => setSwiped(side ? { id: c.id, side } : null)} onTap={() => onOpen(c.id)} onLong={() => { setSwiped(null); setSheet(c) }}
              className={`chat${active === c.id ? ' on' : ''}`}>
              <Avatar name={chatName(c)} url={c.is_group ? c.avatar_url : c.peer_avatar} id={c.is_group ? c.id : c.peer_id} group={c.is_group} showOnline={!c.is_group} />
              <div className="chat-m">
                <div className="row between">
                  <b className="ell">{c.channel && <span className="chan-ic"><Icon n="megaphone" size={15} /></span>}{chatName(c)}</b>
                  <small className={c.unread ? 'acc' : ''}>{mine && !c.is_group && <Ticks read={read} />} {fmtShort(new Date(c.last_message_at))}</small>
                </div>
                <div className="row between">
                  {drafts[c.id] && active !== c.id
                    ? <span className="ell muted"><em className="draft">{t('draft')}:</em> <span dir="auto">{drafts[c.id].replace(/\s+/g, ' ')}</span></span>
                    : <span className="ell muted" dir="auto">{preview(c, me.id)}</span>}
                  {c.muted && <Icon n="bellOff" size={15} />}
                  {c.pinned_at && !showArch && <span className="pin-ic"><Icon n="pin" size={15} /></span>}
                  {c.unread > 0 ? <span className={`badge${c.muted ? ' mute' : ''}`}>{c.unread > 999 ? '999+' : c.unread}</span>
                    : c.marked_unread && <span className={`badge dot${c.muted ? ' mute' : ''}`} />}
                </div>
              </div>
            </SwipeRow>
          )
        })}
        {found.length > 0 && <h4 className="sec">{t('messagesFound')}</h4>}
        {found.map((m) => {
          const c = byChat.get(m.chat_id)
          if (!c) return null
          const text = m.kind === 'file' && !m.body ? m.media_name || '' : m.body
          return (
            <button key={m.id} className="chat" onClick={() => onOpen(m.chat_id, m.id)}>
              <Avatar name={chatName(c)} url={c.is_group ? c.avatar_url : c.peer_avatar} id={c.is_group ? c.id : c.peer_id} group={c.is_group} />
              <div className="chat-m">
                <div className="row between"><b className="ell">{chatName(c)}</b><small>{fmtShort(new Date(m.created_at))}</small></div>
                <span className="ell muted" dir="auto">{m.sender_id === me.id ? `${t('you')}: ` : ''}<Hi s={around(text, q)} q={q} /></span>
              </div>
            </button>
          )
        })}
        {!q && !showArch && filter === 'fav' && !list.length && chats !== null && <p className="muted center pad">{t('favEmpty')}</p>}
        {!q && !showArch && filter === 'unread' && !list.length && chats !== null && <p className="muted center pad">{t('unreadEmpty')}</p>}
        {q.trim().length >= 2 && !list.length && !found.length && <p className="muted center pad">{t('nothingFound')}</p>}
      </div>
      {menu && <div className="scrim clear" onClick={() => setMenu(false)} />}
      <div className={`fab-wrap${menu ? ' open' : ''}`}>
        {menu && (
          <div className="fab-menu">
            <button onClick={() => { setMenu(false); onNew() }}><Icon n="person" size={20} /> {t('newChat')}</button>
            <button onClick={() => { setMenu(false); onGroup() }}><Icon n="group" size={20} /> {t('newGroup')}</button>
            <button onClick={() => { setMenu(false); onChannel() }}><Icon n="megaphone" size={20} /> {t('newChannel')}</button>
          </div>
        )}
        <button className="fab" onClick={() => setMenu(!menu)} aria-label={t('newChat')} aria-expanded={menu}><Icon n={menu ? 'close' : 'edit'} /></button>
      </div>
      {sheet && (
        <div className="scrim" onClick={() => setSheet(null)}>
          <div className="dlg mutes" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 className="ell">{chatName(sheet)}</h3>
            {!sheet.archived && <button className="item" onClick={() => setMine(sheet, { pinned_at: sheet.pinned_at ? null : new Date().toISOString() })}>
              <Icon n="pin" /> {t(sheet.pinned_at ? 'unpinChat' : 'pinChat')}</button>}
            <button className="item" onClick={() => setMine(sheet, sheet.archived ? { archived: false } : { archived: true, pinned_at: null })}>
              <Icon n="archive" /> {t(sheet.archived ? 'unarchive' : 'archive')}</button>
            {sheet.unread > 0 || sheet.marked_unread
              ? <button className="item" onClick={() => markRead(sheet)}><Icon n="check" /> {t('markRead')}</button>
              : <button className="item" onClick={() => setMine(sheet, { marked_unread: true })}><Icon n="chat" /> {t('markUnread')}</button>}
            <button className="item" onClick={() => setMine(sheet, { favorite: !sheet.favorite })}>
              <Icon n="heart" /> {t(sheet.favorite ? 'favOff' : 'favOn')}</button>
            <button className="item" onClick={() => { setMuteChat(sheet); setSheet(null) }}>
              <Icon n={sheet.muted ? 'bell' : 'bellOff'} /> {t(sheet.muted ? 'unmute' : 'mute')}</button>
            <div className="row end"><button className="btn ghost" onClick={() => setSheet(null)}>{t('cancel')}</button></div>
          </div>
        </div>
      )}
      {askDel && <Confirm text={t('deleteChatConfirm')} ok={t('del')} onOk={() => delChat(askDel)} onClose={() => setAskDel(null)} />}
      {muteChat && <MuteSheet chat={muteChat.id} uid={me.id} muted={muteChat.muted} onClose={() => setMuteChat(null)} />}
    </section>
  )
}
