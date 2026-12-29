import '@fontsource-variable/geist'
import '../../index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { IconProvider } from '@clara/ui/patterns/icon-provider'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { ThemeProvider } from '@/providers/theme-provider'
import { Toaster } from '@/components/sonner'
import { initColorTheme } from '@/features/theme/color-theme'
import { THEME_KEY } from '@/lib/storage'
import { DevUiApp } from './app'

initColorTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <IconProvider>
      <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem
        storageKey={THEME_KEY}
        disableTransitionOnChange
      >
        <TooltipProvider delayDuration={300}>
          <DevUiApp />
          <Toaster position="top-right" />
        </TooltipProvider>
      </ThemeProvider>
    </IconProvider>
  </StrictMode>
)
