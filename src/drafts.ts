import { useSyncExternalStore } from 'react'

/** Unsent text per chat, kept on this device (like WhatsApp): restored when the chat opens, shown in the list. */
const KEY = 'nuronchat:drafts'
let all: Record<string, string> = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })()
const subs = new Set<() => void>()
let timer = 0

export const getDraft = (chat: string) => all[chat] || ''

export const setDraft = (chat: string, text: string) => {
  const v = text.trim() ? text.slice(0, 4000) : ''
  if ((all[chat] || '') === v) return
  all = { ...all }
  if (v) all[chat] = v
  else delete all[chat]
  subs.forEach((f) => f())
  clearTimeout(timer)
  timer = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* storage full or off */ } }, 300)
}

export const clearDrafts = () => { all = {}; try { localStorage.removeItem(KEY) } catch { /* off */ } subs.forEach((f) => f()) }

export const useDrafts = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => all)
