import type { ClaraThread } from '@clara/api-contract'
import { ArchiveIcon, SpinnerIcon } from '@phosphor-icons/react'
import { cn } from '@clara/ui/lib/utils'
import { Button } from '@clara/ui/components/button'
import { useToggleThreadArchive } from '@/features/threads/use-toggle-thread-archive'

/**
 * The quick archive control at the left of a sidebar row's status mark. The row
 * reveals it on hover or keyboard focus and must be a `group/thread`.
 */
export function SidebarThreadArchiveButton({ thread }: { thread: ClaraThread }) {
  const { archived, archiving, pending, toggle } = useToggleThreadArchive(thread)
  const label = archived ? 'Reopen thread' : 'Archive thread'

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        'absolute top-2 right-6.5 size-5 rounded text-muted-foreground opacity-0 group-hover/thread:opacity-100 group-has-focus-visible/thread:opacity-100 hover:text-foreground md:top-1 md:right-6 [&_svg]:size-3.5',
        pending && 'opacity-100'
      )}
      aria-label={label}
      title={label}
      disabled={pending || archiving}
      onClick={toggle}
    >
      {pending ? <SpinnerIcon className="animate-spin" /> : <ArchiveIcon />}
    </Button>
  )
}
