import { nick } from '../nicks'
import { useCallback, useEffect, useState } from 'react'
import { startCall } from '../call'
import { fmtShort, t, useLang } from '../i18n'
import { handle, sb, type Profile } from '../sb'
import { Avatar, Header, Icon, toast } from '../ui'

type P = { id: string; name: string; avatar_url: string | null; username: string | null; phone: string | null }
type Row = { id: string; chat_id: string; caller: string; callee: string; video: boolean; state: string; created_at: string; answered_at: string | null; ended_at: string | null; a: P | null; b: P | null }

const dur = (r: Row) => {
  if (!r.answered_at || !r.ended_at) return ''
  const n = Math.max(0, Math.round((+new Date(r.ended_at) - +new Date(r.answered_at)) / 1000))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}

/** Call history: who, in or out, answered or missed; tap the icon to call again. */
export const Calls = ({ me, onOpen }: { me: Profile; onOpen: (chat: string) => void }) => {
  useLang()
  const [rows, setRows] = useState<Row[] | null>(null)
  const load = useCallback(async () => {
    const { data } = await sb.from('calls')
      .select('id, chat_id, caller, callee, video, state, created_at, answered_at, ended_at, a:profiles!calls_caller_fkey(id, name, avatar_url, username, phone), b:profiles!calls_callee_fkey(id, name, avatar_url, username, phone)')
      .order('created_at', { ascending: false }).limit(100)
    setRows((data as unknown as Row[]) || [])
  }, [])
  useEffect(() => {
    load()
    const ch = sb.channel(`calls-tab:${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls', filter: `caller=eq.${me.id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls', filter: `callee=eq.${me.id}` }, load)
      .subscribe()
    return () => { sb.removeChannel(ch) }
  }, [me.id, load])

  const again = async (r: Row, peer: P, video: boolean) => {
    const err = await startCall(r.chat_id, { id: peer.id, name: nick(peer.id) || peer.name || handle(peer), avatar: peer.avatar_url }, video)
    if (err) toast(t(err === 'denied' ? 'camDenied' : err === 'busy' ? 'inCall' : 'callFailed'))
  }

  return (
    <section className="panel">
      <Header title={t('calls')} />
      <div className="rows">
        {rows === null && [0, 1, 2].map((i) => <div key={i} className="chat sk"><span className="av" /><div><i /><i /></div></div>)}
        {rows?.length === 0 && (
          <div className="empty">
            <Icon n="phone" size={40} />
            <b>{t('noCalls')}</b>
            <p>{t('noCallsHint')}</p>
          </div>
        )}
        {rows?.map((r) => {
          const out = r.caller === me.id
          const peer = out ? r.b : r.a
          if (!peer) return null
          const missed = !r.answered_at
          const name = nick(peer.id) || peer.name || handle(peer)
          const what = out ? (missed ? t('callNoAnswer') : t(r.video ? 'vcallOut' : 'callOut')) : (missed ? t(r.state === 'declined' ? 'callDeclined' : 'callMissed') : t(r.video ? 'vcallIn' : 'callIn'))
          return (
            <div key={r.id} className="chat call-row">
              <button className="cr-who" onClick={() => onOpen(r.chat_id)}>
                <Avatar name={name} url={peer.avatar_url} id={peer.id} showOnline />
                <div className="chat-m">
                  <b className={`ell${missed && !out ? ' miss' : ''}`}>{name}</b>
                  <span className={`ell muted call-what${missed ? ' miss' : ''}`}>
                    <span className={`arrow${out ? ' out' : ''}`} aria-hidden="true">↙</span>
                    {what}{dur(r) && ` · ${dur(r)}`}
                  </span>
                </div>
                <small className="muted">{fmtShort(new Date(r.created_at))}</small>
              </button>
              <button className="icon acc" onClick={() => again(r, peer, r.video)} aria-label={t(r.video ? 'videoCall' : 'call')}>
                <Icon n={r.video ? 'vid' : 'phone'} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
