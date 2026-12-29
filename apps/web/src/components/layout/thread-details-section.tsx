import { useEffect, useState, type ReactNode } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'
import {
  ArchiveBoxIcon,
  CaretRightIcon,
  CheckIcon,
  CopyIcon,
  FolderOpenIcon,
} from '@phosphor-icons/react'
import { InfoRow } from '@/components/layout/thread-info-parts'
import { requestMoveThread } from '@/features/threads/move-thread-request'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { formatDateTime, formatRelativeTime } from '@/lib/format'

const ROW_CLASS =
  '-mx-1.5 flex h-auto w-[calc(100%+0.75rem)] items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left font-normal text-muted-foreground outline-none transition-colors hover:state-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring max-md:min-h-11'

/** Identifiers to copy, thread dates, and rare actions, folded away until needed. */
export function ThreadDetailsSection({
  thread,
  onOpenRecords,
}: {
  thread: ClaraThread
  /** Open the read-only retained log, when the hub keeps one for this thread. */
  onOpenRecords?: () => void
}) {
  const [open, setOpen] = usePersistentAccordion('threadDetails')

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full items-center gap-1 rounded-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring max-md:min-h-11">
        <CaretRightIcon
          className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')}
        />
        Details
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1.5">
        <CopyRow label="Thread ID" value={thread.id} />
        <CopyRow label="Harness thread ID" value={thread.harnessThreadID} />
        <CopyRow label="Parent ID" value={thread.parentID} />
        <DirectoryRow value={thread.location.directory} onClick={() => requestMoveThread(thread)} />
        {onOpenRecords && (
          <ActionRow
            label="Retained records…"
            icon={<ArchiveBoxIcon className="size-3.5" aria-hidden />}
            onClick={onOpenRecords}
          />
        )}
        <div className="space-y-1 pt-1">
          <InfoRow
            label="Created"
            value={formatRelativeTime(thread.time.created)}
            title={formatDateTime(thread.time.created)}
          />
          <InfoRow
            label="Updated"
            value={formatRelativeTime(thread.time.updated)}
            title={formatDateTime(thread.time.updated)}
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Opens the Move location dialog; the current directory shows in the tooltip. */
function DirectoryRow({ value, onClick }: { value: string | undefined; onClick: () => void }) {
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label="Move location: Directory"
      onClick={onClick}
      className={ROW_CLASS}
    >
      Directory
      <FolderOpenIcon className="size-3.5" aria-hidden />
    </Button>
  )
  if (!value?.trim()) return button

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="left" sideOffset={6} className="font-mono text-[11px] break-all">
        {value}
      </TooltipContent>
    </Tooltip>
  )
}

function ActionRow({
  label,
  icon,
  onClick,
}: {
  label: string
  icon: ReactNode
  onClick: () => void
}) {
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onClick} className={ROW_CLASS}>
      {label}
      {icon}
    </Button>
  )
}

/** Copies a value on click; the value itself shows only in the tooltip. */
function CopyRow({ label, value }: { label: string; value: string | undefined }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2_000)
    return () => window.clearTimeout(timer)
  }, [copied])

  if (!value?.trim()) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      toast.error('Could not copy to the clipboard.')
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void copy()}
          aria-label={`Copy ${label}`}
          className={ROW_CLASS}
        >
          {label}
          <span className="flex shrink-0 items-center gap-1" aria-live="polite">
            {copied && 'Copied'}
            {copied ? (
              <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
            ) : (
              <CopyIcon className="size-3.5" aria-hidden />
            )}
          </span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left" sideOffset={6} className="font-mono text-[11px] break-all">
        {value}
      </TooltipContent>
    </Tooltip>
  )
}
