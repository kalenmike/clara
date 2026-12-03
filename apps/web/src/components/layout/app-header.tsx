import { Link, useLocation, useNavigate } from 'react-router'
import { Menu, X } from 'lucide-react'
import { Button } from '@clara/ui/components/button'
import { AppHeaderSlot } from '@/components/layout/app-header-slot'
import { ConnectionHealth } from '@/components/layout/connection-health'
import { isChatPath } from '@/lib/routes'

/**
 * Fixed chrome for every connected surface. One row keeps the Clara mark, the
 * stream health, and the current screen's controls; phones add the drawer
 * button, and every surface without a session shows a way back to chat.
 */
export function AppHeader({
  onOpenNav,
}: {
  /** Opens the sidebar drawer. Omitted on full-window surfaces without one. */
  onOpenNav?: () => void
}) {
  const { pathname } = useLocation()
  const navigate = useNavigate()

  return (
    <header className="relative z-30 shrink-0 border-b bg-background pt-[var(--safe-top)]">
      <div className="flex h-12 items-center gap-2 px-3 md:px-4">
        {onOpenNav && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 md:hidden"
            onClick={onOpenNav}
            title="Open navigation"
          >
            <Menu className="size-5" />
            <span className="sr-only">Open navigation</span>
          </Button>
        )}

        <Link
          to="/"
          aria-label="Clara home"
          className="flex min-w-0 shrink-0 items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img src="/clara-mark.png" alt="" className="size-7 shrink-0" />
          <img src="/clara-type.png" alt="Clara" className="hidden h-4 w-auto sm:block" />
        </Link>

        <ConnectionHealth />

        <AppHeaderSlot />

        {!isChatPath(pathname) && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 md:size-8"
            onClick={() => navigate('/')}
            title="Back to chat"
          >
            <X className="size-5 md:size-4" />
            <span className="sr-only">Back to chat</span>
          </Button>
        )}
      </div>
    </header>
  )
}
