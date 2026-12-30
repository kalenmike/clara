import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { configureLabApi, LabApp } from '@clara/lab'
import { initUiSize } from '@clara/ui/lib/ui-size'
import { IconProvider } from '@clara/ui/patterns/icon-provider'
import '@clara/lab/standalone.css'

// Apply the stored interface size before the lab renders. The inline head script
// already set the attribute before paint; this keeps the helper cache in sync.
initUiSize()

// The standalone page has no client to inherit a theme from, so it follows the
// OS light/dark preference. The bundled `/lab` route inherits the client theme
// instead and never touches the document.
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
const applySystemTheme = (): void => {
  document.documentElement.classList.toggle('dark', systemTheme.matches)
}
applySystemTheme()
systemTheme.addEventListener('change', applySystemTheme)

// The standalone lab is served by the lab server on the same origin, so relative
// `/api/...` paths need no base path. The desktop app configures a hub-bridge
// transport with `basePath: '/v1/lab'` instead.
configureLabApi({
  fetch: (input, init) => globalThis.fetch(input, init),
  basePath: '',
})

const root = document.getElementById('root')
if (!root) throw new Error('Clara Lab root element is missing')

createRoot(root).render(
  <StrictMode>
    <div className="lab-root">
      <IconProvider>
        <LabApp />
      </IconProvider>
    </div>
  </StrictMode>
)
