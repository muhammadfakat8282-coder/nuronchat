import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/vazirmatn'
import './index.css'
import { applyTheme } from './theme'
import { applyWall } from './wall'
import App from './App.tsx'

applyTheme()
applyWall()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
