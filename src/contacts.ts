import { useSyncExternalStore } from 'react'

/** People removed from the Contacts list on this device (their chats stay). */
const KEY = 'nuronchat:hidden'
let hidden: string[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } })()
const subs = new Set<() => void>()
const save = (next: string[]) => {
  hidden = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* full */ }
  subs.forEach((f) => f())
}
export const hideContact = (id: string) => { if (!hidden.includes(id)) save([...hidden, id]) }
export const showContact = (id: string) => { if (hidden.includes(id)) save(hidden.filter((x) => x !== id)) }
export const clearHidden = () => save([])
export const useHidden = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => hidden)
