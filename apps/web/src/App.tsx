import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { Toaster } from '@/components/sonner'
import { IconProvider } from '@clara/ui/patterns/icon-provider'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { ClaraProvider } from '@clara/sdk-react'
import { AdapterLinkWatcher } from '@/features/harness/adapter-link-watcher'
import { LiveEvents } from '@/features/events/live-events'
import { WakeCoordinator } from '@/features/wake/wake-coordinator'
import { DesktopCloseCoordinator } from '@/features/desktop/desktop-close-coordinator'
import { installPresenceTracking, readPresenceSnapshot } from '@/features/notifications/presence'
import { ShortcutLeaderHost } from '@/components/shortcuts/shortcut-leader-host'
import { desktopLocalWsUrl } from '@/lib/desktop-runtime'
import { ThemeProvider } from '@/providers/theme-provider'
import { THEME_KEY } from '@/lib/storage'
import { router } from '@/router'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
})

const presence = {
  install: installPresenceTracking,
  snapshot: readPresenceSnapshot,
}

export function App() {
  return (
    <IconProvider>
      <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem
        storageKey={THEME_KEY}
        disableTransitionOnChange
      >
        <QueryClientProvider client={queryClient}>
          <ClaraProvider
            relayWsUrl={import.meta.env.VITE_CLARA_WS_URL}
            resolveLocalWsUrl={desktopLocalWsUrl}
            presence={presence}
            onConnectionReplaced={() => queryClient.clear()}
            onReconnected={() => void queryClient.invalidateQueries()}
            onDisconnected={() => queryClient.clear()}
          >
            <LiveEvents>
              <TooltipProvider delayDuration={300}>
                <ShortcutLeaderHost />
                <RouterProvider router={router} />
                <AdapterLinkWatcher />
                <WakeCoordinator />
                <DesktopCloseCoordinator />
                <Toaster position="top-right" />
              </TooltipProvider>
            </LiveEvents>
          </ClaraProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </IconProvider>
  )
}
