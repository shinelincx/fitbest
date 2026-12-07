import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import './i18n'
import App from './App'
import { DeviceProvider } from './context/DeviceContext'
import NativeRuntime from './platform/NativeRuntime'
import { initPwa } from './platform/pwa'

import { isAndroid } from './platform/runtime'

if (isAndroid) {
  document.documentElement.classList.add('android-app')

  const preventPageSelection = (event: Event) => {
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea'))) return
    event.preventDefault()
  }
  document.addEventListener('contextmenu', preventPageSelection, true)
  document.addEventListener('selectstart', preventPageSelection, true)
}
initPwa()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DeviceProvider>
      <HashRouter>
        <NativeRuntime />
        <App />
      </HashRouter>
    </DeviceProvider>
  </StrictMode>,
)
