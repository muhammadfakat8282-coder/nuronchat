import { loadNicks, useNicks } from './nicks'
import { useEffect, useRef, useState } from 'react'
import { LockScreen } from './screens/Lock'
import { watchCalls } from './call'
import { setGroupCallMe, watchGroupCalls } from './gcall'
import { t, useLang } from './i18n'
import { onPushOpen, refreshPush } from './push'
import { loadBlocks, sb, startPresence, useAuth, type Profile } from './sb'
import { Login, Setup } from './screens/Auth'
import { CallScreen } from './screens/Call'
import { GroupCallScreen } from './screens/GroupCall'
import { Calls } from './screens/Calls'
import { Status, useStatuses } from './screens/Status'
import { Chat } from './screens/Chat'
import { ChatList, useChats } from './screens/ChatList'
import { Info, NewChat, NewChannel, NewGroup, Settings } from './screens/People'
import { Avatar, Icon, Logo, toast, Toasts } from './ui'

// An invite link (?join=TOKEN) is kept until the person has signed in, then offered once.
const JOIN = 'nuronchat:join'
// A personal link (?u=username) opens a chat with that person, also kept through sign-in.
const USER = 'nuronchat:u'
{
  const q = new URLSearchParams(location.search)
  const tok = q.get('join'), u = q.get('u')
  try {
    if (tok) localStorage.setItem(JOIN, tok)
    if (u) localStorage.setItem(USER, u)
  } catch { /* storage off */ }
  if (tok || u) history.replaceState(history.state, '', location.pathname)
}
type Invite = { id: string; title: string | null; avatar_url: string | null; members: number; joined: boolean }

type Tab = 'chats' | 'status' | 'calls' | 'people' | 'settings'
const TABS: Tab[] = ['chats', 'status', 'calls', 'people', 'settings']
type View = { k: 'none' } | { k: 'chat'; id: string; at?: string } | { k: 'info'; id: string } | { k: 'new' } | { k: 'group' } | { k: 'channel' } | { k: 'settings' }

const Main = ({ me }: { me: Profile }) => {
  useLang()
  const { chats, reload } = useChats(me.id)
  useNicks() // re-render names when I rename someone
  useEffect(() => { loadNicks() }, [me.id])
  const st = useStatuses(me)
  const [view, setView] = useState<View>({ k: 'none' })
  const [tab, setTab] = useState<Tab>('chats')
  const [net, setNet] = useState(navigator.onLine)

  useEffect(() => startPresence(me.id, me.show_seen !== false), [me.id, me.show_seen])
  useEffect(() => { loadBlocks() }, [me.id])
  useEffect(() => watchCalls(me.id), [me.id])
  const myPic = me.photo_vis === 'nobody' ? null : me.avatar_url
  useEffect(() => watchGroupCalls({ id: me.id, name: me.name, avatar: myPic }), [me.id])
  useEffect(() => { setGroupCallMe({ id: me.id, name: me.name, avatar: myPic }) }, [me.id, me.name, myPic])
  useEffect(() => {
    const on = () => setNet(true), off = () => setNet(false)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])

  // The phone's back button closes the open pane instead of leaving the app.
  const go = (v: View) => {
    if (view.k === 'none' && v.k !== 'none') history.pushState({ nc: 1 }, '')
    setView(v)
  }
  const back = () => (history.state?.nc ? history.back() : setView({ k: 'none' }))
  useEffect(() => {
    const pop = () => setView((v) => (v.k === 'info' ? (history.pushState({ nc: 1 }, ''), { k: 'chat', id: v.id }) : { k: 'none' }))
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])

  const open = async (id: string, at?: string) => {
    if (!chats?.some((c) => c.id === id)) await reload()
    go({ k: 'chat', id, at })
  }

  // Tapping a notification opens its chat.
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => { refreshPush(); return onPushOpen((id) => openRef.current(id)) }, [me.id])

  // A pending invite link: show the group and ask before joining.
  const [inv, setInv] = useState<{ tok: string; info: Invite } | null>(null)
  useEffect(() => {
    let tok: string | null = null
    try { tok = localStorage.getItem(JOIN); localStorage.removeItem(JOIN) } catch { /* storage off */ }
    if (!tok) return
    sb.rpc('invite_info', { tok }).then(({ data }) => {
      const info = (data as Invite[] | null)?.[0]
      if (!info) return toast(t('badLink'))
      if (info.joined) { toast(t('alreadyIn')); openRef.current(info.id); return }
      setInv({ tok: tok!, info })
    })
  }, [me.id])
  // A pending personal link: open the chat with that person.
  useEffect(() => {
    let u: string | null = null
    try { u = localStorage.getItem(USER); localStorage.removeItem(USER) } catch { /* storage off */ }
    if (!u) return
    sb.rpc('find_user', { p: '@' + u }).then(async ({ data }) => {
      const p = (data as { id: string }[] | null)?.[0]
      if (!p) return toast(u === me.username ? t('thisIsYou') : t('notFound'))
      const { data: id } = await sb.rpc('open_direct', { other: p.id })
      if (id) openRef.current(id as string)
    })
  }, [me.id])
  const join = async () => {
    if (!inv) return
    const { data, error } = await sb.rpc('join_invite', { tok: inv.tok })
    setInv(null)
    if (error) return toast(t('badLink'))
    await reload()
    go({ k: 'chat', id: data as string })
  }

  const unread = (chats || []).reduce((n, c) => n + (c.muted || c.archived ? 0 : Number(c.unread) || (c.marked_unread ? 1 : 0)), 0)
  useEffect(() => { document.title = unread ? `(${unread}) Nuronchat` : 'Nuronchat' }, [unread])

  const chat = 'id' in view ? chats?.find((c) => c.id === view.id) : undefined
  // A chat that disappeared (left the group, deleted) closes its pane; one that is still loading does not.
  const seen = useRef<string | null>(null)
  const retried = useRef<string | null>(null)
  useEffect(() => {
    if (!('id' in view)) { seen.current = null; return }
    if (chat) { seen.current = view.id; return }
    if (!chats) return
    if (seen.current !== view.id && retried.current !== view.id) { retried.current = view.id; reload(); return }
    setView({ k: 'none' })
  }, [chats, chat, view])

  // Going back (info -> chat) slides the other way.
  const depth = view.k === 'info' ? 2 : view.k === 'none' ? 0 : 1
  const prevDepth = useRef(depth)
  const goingBack = depth > 0 && depth < prevDepth.current
  useEffect(() => { prevDepth.current = depth }, [depth])

  let pane = (
    <div className="blank">
      <div className="blank-logo"><Logo size={96} /></div>
      <h2>Nuronchat</h2>
      <p>{t('pickChat')}</p>
    </div>
  )
  // The chat stays mounted under its info page, so going back is instant (no reload, same scroll spot).
  if ((view.k === 'chat' || view.k === 'info') && chat) pane = (
    <>
      <div className={`keepchat${view.k === 'info' ? ' off' : ''}`} aria-hidden={view.k === 'info'}>
        <Chat key={chat.id} me={me} chat={chat} chats={chats || []} at={view.k === 'chat' ? view.at : undefined} onOpen={open} onBack={back} onInfo={() => setView({ k: 'info', id: chat.id })} />
      </div>
      {view.k === 'info' && <div className="pane-over"><Info key={chat.id} me={me} chat={chat} chats={chats || []} onBack={() => setView({ k: 'chat', id: chat.id })} onLeft={() => { reload(); back() }} onMessage={() => setView({ k: 'chat', id: chat.id })} onOpen={(id) => { reload().then(() => setView({ k: 'chat', id })) }} /></div>}
    </>
  )
  if (view.k === 'new') pane = <NewChat chats={chats || []} onBack={back} onOpen={(id) => { reload().then(() => setView({ k: 'chat', id })) }} />
  if (view.k === 'channel') pane = <NewChannel onBack={back} onOpen={(id) => { reload().then(() => setView({ k: 'chat', id })) }} />
  if (view.k === 'group') pane = <NewGroup chats={chats || []} onBack={back} onOpen={(id) => { reload().then(() => setView({ k: 'chat', id })) }} />
  if (view.k === 'settings') pane = <Settings me={me} onBack={back} />

  return (
    <div className={`app${view.k !== 'none' ? ' has-pane' : ''}`}>
      {!net && <div className="offline"><Icon n="globe" size={16} /> {t('offline')}</div>}
      <div className="side">
        <div className="side-c">
          {tab === 'chats' && <ChatList me={me} chats={chats} active={'id' in view ? view.id : null}
            onOpen={open} onNew={() => setTab('people')} onGroup={() => go({ k: 'group' })} onChannel={() => go({ k: 'channel' })} onSettings={() => setTab('settings')} />}
          {tab === 'status' && <Status me={me} st={st} />}
          {tab === 'calls' && <Calls me={me} onOpen={(id) => open(id)} />}
          {tab === 'people' && <NewChat chats={chats || []} onGroup={() => go({ k: 'group' })} onOpen={(id) => open(id)} />}
          {tab === 'settings' && <Settings me={me} />}
        </div>
        <nav className="tabbar" aria-label="Nuronchat" style={{ ['--i' as string]: TABS.indexOf(tab) }}>
          <span className="tb-ind" aria-hidden="true" />
          {([['chats', 'chat', t('chats')], ['status', 'status', t('status')], ['calls', 'phone', t('calls')], ['people', 'person', t('contacts')], ['settings', 'gear', t('settings')]] as const).map(([k, ic, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>
              <span className="tb-i"><Icon n={ic} size={24} />{k === 'chats' && unread > 0 && <i className="tb-badge">{unread > 99 ? '99+' : unread}</i>}{k === 'status' && st.unseen && <i className="tb-badge dot" />}</span>
              <small>{label}</small>
            </button>
          ))}
        </nav>
      </div>
      <div className={`pane${goingBack ? ' back' : ''}`}>{pane}</div>
      <CallScreen />
      <GroupCallScreen me={me} />
      {inv && (
        <div className="scrim" onClick={() => setInv(null)}>
          <div className="dlg join" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <Avatar name={inv.info.title || ''} url={inv.info.avatar_url} id={inv.info.id} size={80} group />
            <h3>{inv.info.title}</h3>
            <p className="muted">{t('members', { n: inv.info.members })}</p>
            <div className="row end">
              <button className="btn ghost" onClick={() => setInv(null)}>{t('cancel')}</button>
              <button className="btn" onClick={join}>{t('join')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function App() {
  const { ready, session, me } = useAuth()
  let body
  if (!ready) body = <div className="boot"><Logo size={72} /></div>
  else if (!session) body = <Login />
  else if (!me) body = <div className="boot"><Logo size={72} /></div>
  else if (!me.name || !me.username) body = <Setup me={me} />
  else body = <Main me={me} />
  return <>{body}{session && me && <LockScreen />}<Toasts /></>
}
