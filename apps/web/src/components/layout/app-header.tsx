import type { CSSProperties } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Button } from '@clara/ui/components/button'
import { SidePanelToggleIcon } from '@clara/ui/components/side-panel-toggle-icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
import { ClaraMark } from '@/components/brand/clara-mark'
import { ClaraWordmark } from '@/components/brand/clara-wordmark'
import {
  AppHeaderActionsSlot,
  AppHeaderPanelActionsSlot,
  AppHeaderPanelTabsSlot,
  AppHeaderSlot,
} from '@/components/layout/app-header-slot'
import { ConnectionHealth } from '@/components/layout/connection-health'
import { useSidePanelWidthState } from '@/components/layout/side-panel-width'
import { useSidebarWidthState } from '@/components/layout/sidebar-width'
import { MasterControlHost } from '@/components/master-control/master-control'
import { lastChatEntryPath } from '@/features/spaces/active-thread'
import { claraBuildStamp, claraSurfaceLabel, claraVersion } from '@/lib/build-info'
import { isChatPath, isThreadPath, returnRoutePath } from '@/lib/routes'
import { designPxToRem } from '@/lib/ui-scale'
import { cn } from '@clara/ui/lib/utils'
import { ListIcon, XIcon } from '@phosphor-icons/react'

/**
 * Fixed chrome for every connected surface. One row keeps the Clara mark, the
 * stream health, and the current screen's controls; phones add the drawer
 * button, and every surface without a thread shows a way back to chat.
 */
export function AppHeader({
  onOpenNav,
}: {
  /** Opens the sidebar drawer. Omitted on full-window surfaces without one. */
  onOpenNav?: () => void
}) {
  const location = useLocation()
  const { pathname } = location
  const navigate = useNavigate()
  const closePath = returnRoutePath(location.state, lastChatEntryPath())
  const homePath = isChatPath(pathname) ? pathname : lastChatEntryPath()
  const sidebar = useSidebarWidthState()
  const sidebarOpen = sidebar?.open ?? false
  const hasSidebar = sidebar != null
  const showSidebar = hasSidebar && sidebarOpen
  const sidePanel = useSidePanelWidthState()
  const hideMobileBrand = isThreadPath(pathname)
  const hideMobileHealth = isChatPath(pathname)
  // Continue the sidebars' borders up through the header so the thread title
  // and actions read as part of that column instead of floating on their own.
  const showSidebarDivider = showSidebar && isThreadPath(pathname)
  const showSidePanelDivider = Boolean(sidePanel?.docked && isThreadPath(pathname))
  const headerStyle = {
    ...(showSidebar && sidebar ? { '--sidebar-width': designPxToRem(sidebar.width) } : {}),
    ...(showSidePanelDivider && sidePanel
      ? { '--side-panel-width': designPxToRem(sidePanel.width) }
      : {}),
  } as CSSProperties
  const hasHeaderStyle = showSidebar || showSidePanelDivider

  return (
    <header
      className="relative z-30 shrink-0 border-b bg-background pt-[var(--safe-top)]"
      style={hasHeaderStyle ? headerStyle : undefined}
    >
      <MasterControlHost />
      <div className={cn('flex h-12 items-center', showSidebar ? 'px-3 md:px-0' : 'px-3 md:px-4')}>
        <div
          className={cn(
            'flex min-w-0 items-center gap-2 pr-2',
            showSidebar && 'md:w-[var(--sidebar-width)] md:shrink-0 md:px-4 md:pr-4',
            showSidebarDivider && 'md:self-stretch md:border-r'
          )}
        >
          {onOpenNav && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0 md:hidden"
              onClick={onOpenNav}
              title="Open navigation"
            >
              <ListIcon className="size-5" />
              <span className="sr-only">Open navigation</span>
            </Button>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                to={homePath}
                aria-label="Clara home"
                className={cn(
                  'flex min-w-0 shrink-0 items-center gap-2 rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  hideMobileBrand && 'max-md:hidden'
                )}
              >
                <ClaraMark className="size-7" />
                <Text as="span" variant="heading" className="hidden sm:block">
                  <ClaraWordmark />
                </Text>
              </Link>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              align="start"
              sideOffset={6}
              className="flex flex-col items-start gap-0.5 py-2 text-left"
            >
              <Text as="span" variant="inherit" weight="medium">
                {claraSurfaceLabel()}
              </Text>
              <Text as="span" variant="inherit" font="mono">
                {claraVersion}
              </Text>
              <Text as="span" variant="caption" font="mono" tone="muted">
                {claraBuildStamp}
              </Text>
            </TooltipContent>
          </Tooltip>

          <ConnectionHealth className={cn(hideMobileHealth && 'max-md:hidden')} />

          {sidebar && (
            <Button
              id="toggle-sidebar-pane"
              variant="ghost"
              size="icon"
              onClick={sidebar.toggle}
              aria-controls="app-sidebar-pane"
              aria-expanded={sidebar.open}
              title={sidebar.open ? 'Hide sidebar' : 'Show sidebar'}
              className={cn(
                'hidden size-8 shrink-0 md:inline-flex',
                // Sit at the sidebar column's edge, or after the logo without one.
                sidebar.open ? 'ml-auto' : 'ml-2',
                // The arrow shows the state, so keep the fill for hover only,
                // matching the side panel toggle.
                'aria-expanded:bg-none! aria-expanded:hover:state-hover!'
              )}
            >
              <SidePanelToggleIcon side="left" open={sidebar.open} />
              <span className="sr-only">{sidebar.open ? 'Hide sidebar' : 'Show sidebar'}</span>
            </Button>
          )}
        </div>

        <div
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2',
            // A thread pads its own column so the title centers over the transcript.
            showSidebar && !isThreadPath(pathname) && 'md:pl-3 md:pr-4'
          )}
        >
          <AppHeaderSlot />
          <AppHeaderActionsSlot className="shrink-0 md:hidden" />

          {!isChatPath(pathname) && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0 md:size-8"
              onClick={() => navigate(closePath, { replace: true })}
              title="Back to chat"
            >
              <XIcon className="size-5 md:size-4" />
              <span className="sr-only">Back to chat</span>
            </Button>
          )}
        </div>

        {showSidePanelDivider && (
          <div
            data-region="side-panel-header"
            className="hidden md:flex md:w-[var(--side-panel-width)] md:shrink-0 md:self-stretch md:items-center md:gap-1 md:border-l md:bg-sidebar/40 md:pr-4 md:pl-2"
          >
            <AppHeaderPanelTabsSlot />
            <AppHeaderPanelActionsSlot className="shrink-0" />
          </div>
        )}
      </div>
    </header>
  )
}
