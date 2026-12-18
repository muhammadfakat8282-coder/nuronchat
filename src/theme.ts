// Theme: follow the phone ('auto'), or always light / dark. Kept in localStorage, applied before the first paint.
export type Theme = 'auto' | 'light' | 'dark'
const KEY = 'nuronchat:theme'

export const getTheme = (): Theme => {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'auto'
}

const dark = () => getTheme() === 'dark' || (getTheme() === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)

export const applyTheme = () => {
  const th = getTheme()
  if (th === 'auto') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = th
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark() ? '#0B1220' : '#FFFFFF')
}

export const setTheme = (th: Theme) => {
  if (th === 'auto') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, th)
  applyTheme()
}

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme)
