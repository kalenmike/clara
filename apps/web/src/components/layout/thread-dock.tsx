import type { ReactNode } from 'react'
import { cn } from '@clara/ui/lib/utils'

/**
 * The thread shell's two working regions. The center swaps between the chat
 * transcript and a file while the right dock, its width, and its scroll state
 * stay mounted. The page header and the app sidebar stay outside this frame.
 */
export function ThreadDock({
  children,
  aside,
  className,
}: {
  children: ReactNode
  aside?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex h-full min-h-0', className)} data-region="thread-dock">
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-region="content">
        {children}
      </main>
      {aside}
    </div>
  )
}
