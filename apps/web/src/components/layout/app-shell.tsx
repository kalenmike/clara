import { useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { MoveThreadDialogHost } from '@/components/chat/move-thread-dialog-host'
import { ConnectionSplash } from '@/components/connect/connection-splash'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@clara/ui/components/sheet'
import { AppHeader } from '@/components/layout/app-header'
import { AppHeaderSlotProvider } from '@/components/layout/app-header-slot'
import { HarnessBanner } from '@/components/layout/harness-banner'
import { shouldCloseDrawerOnPathChange } from '@/components/layout/mobile-drawer'
import { RainBackdrop } from '@/components/layout/rain-backdrop'
import { RouteProgress } from '@/components/layout/route-progress'
import { Sidebar, SidebarContent } from '@/components/layout/sidebar'
import { SidePanelWidthProvider } from '@/components/layout/side-panel-width'
import { SidebarWidthProvider, useSidebarWidthState } from '@/components/layout/sidebar-width'
import { ComposerHeaderSlotProvider } from '@/features/chat/composer-header-slot'
import {
  hasPendingThreadListFocus,
  requestThreadListFocus,
  subscribeThreadListFocus,
} from '@/features/shortcuts/thread-list-focus'
import { useLeaderCommands } from '@/features/shortcuts/use-leader-commands'
import {
  handleNavigationClickCapture,
  handleNavigationKeyDownCapture,
} from '@/features/navigation/use-navigation-region'
import { rememberChatRoute } from '@/features/spaces/active-thread'
import { useLegacyDraftMigration } from '@/features/threads/use-legacy-draft-migration'
import { isThreadPath } from '@/lib/routes'
import { UpdateBanner } from '@/components/pwa/update-banner'
import { ArchiveCheckDialog } from '@/components/threads/archive-check-dialog'
import { ConnectedProviders } from '@/providers/connected-providers'
import { useClaraConnection } from '@clara/sdk-react'

/** The desktop sidebar collapses through the leader; mobile keeps its drawer. */
function SidebarPaneCommands() {
  const sidebar = useSidebarWidthState()
  const toggle = sidebar?.toggle

  useLeaderCommands({
    'toggle-sidebar': () => {
      if (!toggle || !window.matchMedia('(min-width: 768px)').matches) return
      toggle()
    },
  })

  return null
}

export function AppShell() {
  const { status } = useClaraConnection()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const composerOpen = isThreadPath(location.pathname)
  const previousPathnameRef = useRef(location.pathname)

  useEffect(() => {
    const previousPathname = previousPathnameRef.current
    previousPathnameRef.current = location.pathname
    if (shouldCloseDrawerOnPathChange(previousPathname, location.pathname)) {
      setMobileOpen(false)
    }
  }, [location.pathname])

  useEffect(() => {
    rememberChatRoute(location.pathname)
  }, [location.pathname])

  useEffect(() => {
    const reveal = () => {
      if (window.matchMedia('(min-width: 768px)').matches) return
      setMobileOpen(true)
    }
    const unsubscribe = subscribeThreadListFocus(reveal)
    if (hasPendingThreadListFocus()) reveal()
    return unsubscribe
  }, [])

  useLeaderCommands({ 'thread-list': requestThreadListFocus })
  useLegacyDraftMigration()

  if (status === 'connecting') {
    return <ConnectionSplash label="Connecting to the hub…" />
  }

  if (status !== 'connected') {
    return <Navigate to="/connect" replace state={{ from: location.pathname }} />
  }

  return (
    <ConnectedProviders>
      <MoveThreadDialogHost />
      <ArchiveCheckDialog />
      <SidebarWidthProvider>
        <SidebarPaneCommands />
        <SidePanelWidthProvider>
          <AppHeaderSlotProvider>
            <ComposerHeaderSlotProvider>
              <div
                className="relative flex h-full flex-col overflow-hidden bg-background pb-[env(safe-area-inset-bottom)] text-foreground"
                onKeyDownCapture={handleNavigationKeyDownCapture}
                onClickCapture={handleNavigationClickCapture}
              >
                <AppHeader onOpenNav={() => setMobileOpen(true)} />

                <div className="flex min-h-0 flex-1 overflow-hidden" data-region="body">
                  <Sidebar />

                  {/* Full-height sheet: the drawer covers the app header, as the
                  pinned sidebar starts below it. */}
                  <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                    <SheetContent
                      side="left"
                      className="gap-0 p-0"
                      // Inline width beats the sheet's `data-[side=left]:w-3/4` and leaves a
                      // 44px strip of scrim to tap out, while capping the list on wide phones.
                      style={{ width: 'min(24rem, calc(100vw - 2.75rem))' }}
                      showCloseButton={false}
                    >
                      <SheetTitle className="sr-only">Navigation</SheetTitle>
                      <SheetDescription className="sr-only">Projects and threads</SheetDescription>
                      <SidebarContent onNavigate={() => setMobileOpen(false)} scope="drawer" />
                    </SheetContent>
                  </Sheet>

                  <div className="flex min-w-0 flex-1 flex-col" data-region="thread">
                    <UpdateBanner />
                    <HarnessBanner />
                    <div className="min-h-0 flex-1">
                      {/* The rain comes first so positioned views paint over it. No
                      z-index here: the maximized composer must cover the header. */}
                      <div className="relative h-full" data-rain-root>
                        <RainBackdrop ambient={composerOpen} />
                        <RouteProgress />
                        <Outlet />
                      </div>
                    </div>
                  </div>
                </div>

                {/* The shell reserves a footer region for a future status dock;
                nothing renders there today, so it takes no height. */}
                <footer className="hidden" data-region="footer" aria-hidden="true" />

                {/* The composer sits on the popover surface, so its safe-area
                strip must match it instead of leaving the shell background
                visible as a darker band under the dock. */}
                {composerOpen && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[env(safe-area-inset-bottom)] bg-popover"
                  />
                )}
              </div>
            </ComposerHeaderSlotProvider>
          </AppHeaderSlotProvider>
        </SidePanelWidthProvider>
      </SidebarWidthProvider>
    </ConnectedProviders>
  )
}
