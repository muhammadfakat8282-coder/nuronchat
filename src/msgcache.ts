import type { Message } from './sb'

/** The latest messages of recent chats, kept on this device so a chat opens at once (the server copy replaces them). */
const KEY = 'nuronchat:msgs'
const PER_CHAT = 40, CHATS = 30
let all: Record<string, { at: number; m: Message[] }> | null = null
let timer = 0
const load = () => {
  if (!all) try { all = JSON.parse(localStorage.getItem(KEY) || '{}') } catch { all = {} }
  return all!
}
const save = () => {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    const keep = Object.entries(load()).sort((a, b) => b[1].at - a[1].at).slice(0, CHATS)
    all = Object.fromEntries(keep)
    try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { try { localStorage.removeItem(KEY) } catch { /* ignore */ } }
  }, 400)
}
export const cachedMsgs = (chat: string): Message[] | null => load()[chat]?.m || null
export const cacheMsgs = (chat: string, msgs: Message[]) => {
  const m = msgs.filter((x) => !x.pending && !x.failed).slice(-PER_CHAT)
    .map(({ localUrl: _u, localThumb: _t, ...x }) => x as Message)
  load()[chat] = { at: Date.now(), m }
  save()
}
export const clearMsgCache = () => { all = {}; clearTimeout(timer); try { localStorage.removeItem(KEY) } catch { /* ignore */ } }
export const dropMsgs = (chat: string) => { delete load()[chat]; save() }
