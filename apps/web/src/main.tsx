import '@fontsource-variable/geist'
import './index.css'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { AppErrorBoundary } from './components/errors/app-error-boundary'
import { startServiceWorker } from './features/pwa/update-store'
import { initColorTheme } from './features/theme/color-theme'
import { initUiSize } from '@clara/ui/lib/ui-size'
import { installDesktopExternalLinks } from './lib/desktop-links'
import { removeLegacyThreadWording } from './lib/legacy-thread-wording'
import { capturePairingLink } from '@clara/sdk/browser'

// The constant condition lets a build drop the import and its chunk.
const DevTools = import.meta.env.DEV
  ? lazy(() => import('./components/dev-tools/dev-tools').then((m) => ({ default: m.DevTools })))
  : null

capturePairingLink()
initColorTheme()
initUiSize()
installDesktopExternalLinks()
removeLegacyThreadWording()
startServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
    {DevTools && (
      <Suspense fallback={null}>
        <DevTools />
      </Suspense>
    )}
  </StrictMode>
)
