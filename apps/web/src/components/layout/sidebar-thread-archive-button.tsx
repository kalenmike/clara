import { ArchiveIcon, SpinnerIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import type { useToggleThreadArchive } from '@/features/threads/use-toggle-thread-archive'

export type ThreadArchiveToggle = ReturnType<typeof useToggleThreadArchive>

/**
 * The quick archive control at the left of a sidebar row's status mark. The row
 * reveals it on hover or keyboard focus and must be a `group/thread`.
 */
export function SidebarThreadArchiveButton({ archive }: { archive: ThreadArchiveToggle }) {
  const label = archive.archived ? 'Reopen thread' : 'Archive thread'

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        'absolute top-2 right-6.5 size-5 rounded-control text-muted-foreground opacity-0 group-hover/thread:opacity-100 group-has-focus-visible/thread:opacity-100 hover:text-foreground md:top-1 md:right-6 [&_svg]:size-3.5',
        archive.pending && 'opacity-100'
      )}
      aria-label={label}
      title={label}
      disabled={archive.pending || archive.archiving}
      onClick={archive.toggle}
    >
      {archive.pending ? <SpinnerIcon className="animate-spin" /> : <ArchiveIcon />}
    </Button>
  )
}
