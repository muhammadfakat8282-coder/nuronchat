import { useSyncExternalStore } from 'react'
import { sb } from './sb'

/** Names I saved people under (table contact_names, only mine), kept on the device too so they show at once. */
const KEY = 'nuronchat:nicks'
let nicks: Record<string, string> = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })()
const subs = new Set<() => void>()
const put = (next: Record<string, string>) => {
  nicks = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* full */ }
  subs.forEach((f) => f())
}
export const nick = (id: string | null | undefined) => (id ? nicks[id] : undefined)
/** My saved name for a person, else their own name. */
export const nameOf = (id: string | null | undefined, own: string | null | undefined) => nick(id) || own || ''
export const useNicks = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => nicks)
export const loadNicks = async () => {
  const { data, error } = await sb.from('contact_names').select('contact_id, name')
  if (error || !data) return
  put(Object.fromEntries(data.map((r) => [r.contact_id as string, r.name as string])))
}
/** Save (or with an empty name, remove) the name I give someone. */
export const setNick = async (me: string, id: string, name: string) => {
  const v = name.trim().slice(0, 64)
  const { error } = v
    ? await sb.from('contact_names').upsert({ owner_id: me, contact_id: id, name: v, updated_at: new Date().toISOString() })
    : await sb.from('contact_names').delete().eq('owner_id', me).eq('contact_id', id)
  if (error) throw error
  const next = { ...nicks }
  if (v) next[id] = v; else delete next[id]
  put(next)
}
export const clearNicks = () => { try { localStorage.removeItem(KEY) } catch { /* ignore */ } put({}) }
