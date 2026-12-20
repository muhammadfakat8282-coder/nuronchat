// App lock: a 4-digit passcode (and optionally Face ID / fingerprint) kept on this device only.
// It is a privacy screen in front of the app, not account security: signing in again on another device is not affected.
import { useSyncExternalStore } from 'react'

const KEY = 'nuronchat:lock'
const AWAY = 'nuronchat:away'
export type LockCfg = { salt: string; hash: string; after: number; bio?: string }

const b64 = (u: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(u)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export const getLock = (): LockCfg | null => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.hash ? v : null } catch { return null }
}
const save = (c: LockCfg | null) => {
  try { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY) } catch { /* storage off */ }
  cfgSubs.forEach((f) => f())
}
const cfgSubs = new Set<() => void>()
export const useLockCfg = () => useSyncExternalStore((f) => (cfgSubs.add(f), () => cfgSubs.delete(f)), () => localStorage.getItem(KEY))

const derive = async (pin: string, salt: string) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 150_000 }, key, 256))
}

export const setPin = async (pin: string) => {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)))
  const old = getLock()
  save({ salt, hash: await derive(pin, salt), after: old?.after ?? 60, bio: old?.bio })
  locked = false; emit()
}
export const checkPin = async (pin: string) => {
  const c = getLock()
  return !!c && (await derive(pin, c.salt)) === c.hash
}
export const setAfter = (after: number) => { const c = getLock(); if (c) save({ ...c, after }) }
export const clearLock = () => { save(null); locked = false; emit() }

// Face ID / Touch ID / fingerprint through WebAuthn (a platform passkey only used to ask "is it you?").
export const bioAvailable = async () => {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() } catch { return false }
}
export const enableBio = async () => {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Nuronchat', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Nuronchat lock', displayName: 'Nuronchat' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
    },
  }) as PublicKeyCredential | null
  const c = getLock()
  if (!cred || !c) return false
  save({ ...c, bio: b64(cred.rawId) })
  return true
}
export const disableBio = () => { const c = getLock(); if (c) save({ ...c, bio: undefined }) }
export const bioUnlock = async () => {
  const c = getLock()
  if (!c?.bio) return false
  try {
    const r = await navigator.credentials.get({
      publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: unb64(c.bio) }], userVerification: 'required', timeout: 60_000 },
    })
    if (r) { unlock(); return true }
  } catch { /* cancelled */ }
  return false
}

// Locked state: locked when the app opens, and when it comes back after being away longer than 'after' seconds.
let locked = !!getLock()
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
export const useLocked = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => locked)
export const unlock = () => { locked = false; emit() }
export const lockNow = () => { if (getLock()) { locked = true; emit() } }

document.addEventListener('visibilitychange', () => {
  const c = getLock()
  if (!c) return
  if (document.visibilityState === 'hidden') {
    try { localStorage.setItem(AWAY, String(Date.now())) } catch { /* storage off */ }
    // 'Immediately': cover the app before the phone takes its app-switcher picture.
    if (c.after === 0) lockNow()
  } else {
    const away = Number(localStorage.getItem(AWAY)) || 0
    if (Date.now() - away >= c.after * 1000) lockNow()
  }
})
