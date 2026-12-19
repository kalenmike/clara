import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  PanelApp,
  PanelThemeProvider,
  applyStoredPanelTheme,
  configurePanelHubClient,
} from '@clara/panel'
import { IconProvider } from '@clara/ui/patterns/icon-provider'
// The served page owns its document, so it uses the standalone entry; the
// bundled `/hub` route imports `globals.css` + `shell.css` itself.
import '@clara/panel/styles/standalone.css'

applyStoredPanelTheme()
// The hub service serves this page on its own origin and authenticates the
// hub API with the same-origin cookie, so the default served client is enough.
configurePanelHubClient({})

const root = document.getElementById('root')
if (!root) throw new Error('The panel root element is missing')

createRoot(root).render(
  <StrictMode>
    <PanelThemeProvider>
      <IconProvider>
        <PanelApp />
      </IconProvider>
    </PanelThemeProvider>
  </StrictMode>
)
