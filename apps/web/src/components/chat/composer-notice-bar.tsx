import type { ReactNode } from 'react'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { THREAD_COLUMN } from '@/components/chat/thread-column'

/**
 * A full-width notice band at the top of the composer. The band and its bottom
 * border span the composer, while the text and controls line up with the
 * transcript column.
 */
export function ComposerNoticeBar({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="shrink-0 border-b bg-amber-500/10 px-3 py-2 max-md:px-2">
      <Text
        as="div"
        variant="caption"
        className={cn(THREAD_COLUMN, 'flex flex-wrap items-center gap-x-3 gap-y-1.5')}
      >
        {icon}
        {children}
      </Text>
    </div>
  )
}
