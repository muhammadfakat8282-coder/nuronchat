import { useLayoutEffect, useRef, useState } from 'react'
import { EMOJI } from '../emoji'
import { t } from '../i18n'
import { Icon, type IconName } from '../ui'

export type Action = { icon: IconName; label: string; danger?: boolean; run: () => void }
const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏']
const PILL = 58, GAP = 10, ROW = 48, PAD = 12

/** Long-press menu: the message lifted over a blurred chat, quick reactions above, actions below, "+" for every emoji. */
export const MsgMenu = ({ node, mine, onReact, actions, onClose }: {
  node: HTMLElement; mine?: string; onReact: (e: string) => void; actions: Action[]; onClose: () => void
}) => {
  const host = useRef<HTMLDivElement>(null)
  const [all, setAll] = useState(false)
  const [tab, setTab] = useState(0)
  const rect = node.getBoundingClientRect()

  // A copy of the bubble, shown where the real one is (it can't be moved out of the list).
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const c = node.cloneNode(true) as HTMLElement
    c.querySelectorAll('video, audio, [id]').forEach((v) => (v.tagName === 'VIDEO' || v.tagName === 'AUDIO' ? v.remove() : v.removeAttribute('id')))
    // Keep the row's classes (mine / first) so the copy has the same colours and corners.
    const row = document.createElement('div')
    row.className = node.parentElement?.className.replace('flash', '') || 'msg'
    row.append(c)
    el.replaceChildren(row)
  }, [node])

  // Fit message + pill + menu on screen; a very tall message is cut off at the bottom.
  const vh = innerHeight, vw = innerWidth
  const menuH = actions.length * ROW + 12
  const room = vh - 2 * PAD - PILL - menuH - 2 * GAP
  const bubH = Math.max(60, Math.min(rect.height, room))
  const total = PILL + GAP + bubH + GAP + menuH
  const top = Math.max(PAD, Math.min(rect.top - PILL - GAP, vh - PAD - total))
  const right = rect.left + rect.width / 2 > vw / 2
  // In right-to-left languages flex-end is the left side.
  const rtl = getComputedStyle(node).direction === 'rtl'
  const side = right ? { right: Math.max(8, vw - rect.right) } : { left: Math.max(8, rect.left) }
  const quick = mine && !QUICK.includes(mine) ? [...QUICK.slice(0, 5), mine] : QUICK

  const pick = (e: string) => { onReact(e); onClose() }

  if (all) return (
    <div className="mm-scrim" onClick={onClose}>
      <div key="sheet" className="mm-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('react')}>
        <div className="mm-tabs">
          {EMOJI.map((x, i) => <button key={x.k} className={i === tab ? 'on' : ''} onClick={() => setTab(i)}>{x.k}</button>)}
        </div>
        <div className="mm-grid">
          {EMOJI[tab].list.map((e) => <button key={e} className={mine === e ? 'on' : ''} onClick={() => pick(e)}>{e}</button>)}
        </div>
      </div>
    </div>
  )

  return (
    <div className="mm-scrim" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }}>
      <div key="menu" className={`mm${right !== rtl ? ' r' : ''}`} style={{ top, ...side }} onClick={(e) => e.stopPropagation()}>
        <div className="mm-pill">
          {quick.map((e) => <button key={e} className={mine === e ? 'on' : ''} onClick={() => pick(e)} aria-label={e}>{e}</button>)}
          <button className="mm-more" onClick={() => setAll(true)} aria-label={t('moreEmoji')}><Icon n="plus" size={22} /></button>
        </div>
        <div className="mm-bub" ref={host} style={{ height: bubH, width: rect.width }} aria-hidden="true" />
        <div className="mm-acts" role="menu">
          {actions.map((a) => (
            <button key={a.label} role="menuitem" className={a.danger ? 'danger' : ''} onClick={() => { a.run(); onClose() }}>
              <span>{a.label}</span><Icon n={a.icon} size={20} />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
