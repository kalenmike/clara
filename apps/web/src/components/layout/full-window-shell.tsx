import type { ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { ConnectionSplash } from '@/components/connect/connection-splash'
import { AppHeader } from '@/components/layout/app-header'
import { requestThreadListFocus } from '@/features/shortcuts/thread-list-focus'
import { useLeaderCommands } from '@/features/shortcuts/use-leader-commands'
import { lastChatEntryPath } from '@/features/spaces/active-thread'
import { returnRoutePath } from '@/lib/routes'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * Frame for a destination that replaces the project sidebar instead of sitting
 * inside it. It keeps the fixed header and its section tabs, takes the viewport
 * height, and leaves the remaining slot to the surface: the Cases and
 * Settings pages fill it with a scrolling page, while the panel and lab mount
 * their own flex roots.
 */
export function FullWindowShell({ children }: { children: ReactNode }) {
  const { status, booting } = useClaraConnection()
  const location = useLocation()
  const navigate = useNavigate()

  useLeaderCommands({
    'thread-list': () => {
      requestThreadListFocus()
      navigate(returnRoutePath(location.state, lastChatEntryPath()))
    },
  })

  if (booting) return <ConnectionSplash label="Checking connection…" />
  if (status === 'connecting') return <ConnectionSplash label="Connecting to the hub…" />
  if (status !== 'connected') {
    return <Navigate to="/connect" replace state={{ from: location.pathname }} />
  }

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <AppHeader />
      {children}
    </div>
  )
}
