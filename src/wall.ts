// Chat wallpaper: kept on this device (localStorage), applied to <html> as data-wall (+ --wall-img for a photo).
// The look of each one is in index.css ([data-wall='…'] sets --chat-bg); the same rules paint the swatches in Settings.
export const WALLS = ['def', 'doodle', 'sky', 'mint', 'sand', 'rose', 'lilac', 'slate', 'sunset', 'ocean', 'aurora', 'photo'] as const
export type Wall = (typeof WALLS)[number]
const KEY = 'nuronchat:wall'
const IMG = 'nuronchat:wallimg'
const DIM = 'nuronchat:walldim'

const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }

export const getWall = (): Wall => {
  const v = get(KEY) as Wall | null
  return v && WALLS.includes(v) && (v !== 'photo' || get(IMG)) ? v : 'def'
}
export const wallImg = () => get(IMG)
export const wallDim = () => get(DIM) !== '0'

export const applyWall = () => {
  const r = document.documentElement
  const w = getWall()
  if (w === 'def') delete r.dataset.wall
  else r.dataset.wall = w
  const img = wallImg()
  if (img) r.style.setProperty('--wall-img', `url("${img}")`)
  else r.style.removeProperty('--wall-img')
  if (wallDim()) r.dataset.wallDim = ''
  else delete r.dataset.wallDim
}

export const setWall = (w: Wall) => {
  try { if (w === 'def') localStorage.removeItem(KEY); else localStorage.setItem(KEY, w) } catch { /* storage off */ }
  applyWall()
}
export const setWallDim = (on: boolean) => {
  try { localStorage.setItem(DIM, on ? '1' : '0') } catch { /* storage off */ }
  applyWall()
}

/** A photo from the gallery, made smaller (longest side 1280 px, JPEG) so it fits in localStorage. */
export const setWallPhoto = async (f: Blob) => {
  const bmp = await createImageBitmap(f)
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  let q = 0.8
  let url = c.toDataURL('image/jpeg', q)
  while (url.length > 900_000 && q > 0.4) { q -= 0.15; url = c.toDataURL('image/jpeg', q) }
  localStorage.setItem(IMG, url) // throws when storage is full: the caller shows an error
  setWall('photo')
}
