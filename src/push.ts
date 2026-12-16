// Web Push: this device's subscription, saved for the signed-in user (save_push / drop_push),
// encrypted and sent by the `push` Edge Function when a message arrives.
import { getLang } from './i18n'
import { sb } from './sb'

const FN = `${import.meta.env.VITE_SUPABASE_URL || ''}/functions/v1/push`
const PREF = 'nuronchat:push'

export type PushState = 'unsupported' | 'ios' | 'denied' | 'default' | 'on' | 'off'

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const pref = () => { try { return localStorage.getItem(PREF) } catch { return null } }
const setPref = (v: string) => { try { localStorage.setItem(PREF, v) } catch { /* storage off */ } }

export const pushState = (): PushState => {
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!ok) return isIos() && !standalone() ? 'ios' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission === 'default') return 'default'
  return pref() === 'off' ? 'off' : 'on'
}

const urlKey = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))

/** Subscribe this device (asks for permission if needed). Returns the new state. */
export const enablePush = async (): Promise<PushState> => {
  if (pushState() === 'unsupported' || pushState() === 'ios') return pushState()
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') return pushState()
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    const { key } = await fetch(`${FN}?action=key`).then((r) => r.json())
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(key) })
  }
  const { error } = await sb.rpc('save_push', { s: sub.toJSON(), l: getLang() })
  if (error) throw error
  setPref('on')
  return 'on'
}

/** Stop notifications on this device. `keep` leaves the user's choice as it was (used when logging out). */
export const disablePush = async (keep = false): Promise<PushState> => {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) { await sb.rpc('drop_push', { e: sub.endpoint }); await sub.unsubscribe() }
  } catch { /* nothing to undo */ }
  if (!keep) setPref('off')
  return pushState()
}

/** On start: keep the saved subscription fresh (new user on this device, language, rotated endpoint). */
export const refreshPush = () => { if (pushState() === 'on') enablePush().catch(() => {}) }

/** Opens a chat when a notification is tapped: from the URL (?chat=) or a message from the service worker. */
export const onPushOpen = (open: (id: string) => void) => {
  const q = new URLSearchParams(location.search).get('chat')
  if (q) { history.replaceState(history.state, '', location.pathname); open(q) }
  const msg = (e: MessageEvent) => { if (e.data?.chat) open(e.data.chat) }
  navigator.serviceWorker?.addEventListener('message', msg)
  return () => navigator.serviceWorker?.removeEventListener('message', msg)
}
