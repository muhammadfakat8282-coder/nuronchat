/** Shared media rules: one voice note / round video plays at a time, and leaving the app stops it (like WhatsApp). */
let playing: HTMLMediaElement | null = null

/** Call right before el.play(): pauses whatever else was playing. */
export const claim = (el: HTMLMediaElement) => { if (playing && playing !== el) playing.pause(); playing = el }
export const isCurrent = (el: HTMLMediaElement) => playing === el
/** The element is going away (bubble removed): stop it, a detached element can keep playing. */
export const release = (el: HTMLMediaElement | null) => { if (!el) return; el.pause(); if (playing === el) playing = null }

const stop = () => { playing?.pause() }
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
  addEventListener('pagehide', stop)
}

/** iPhone: record mode while the mic is open, back to normal ('auto') as soon as recording stops.
 *  Never switch it at the moment of playing: a switch interrupts the sound that is just starting. */
export const audioMode = (type: 'play-and-record' | 'auto') => {
  const as = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  if (as && as.type !== type) try { as.type = type } catch { /* not allowed */ }
}
