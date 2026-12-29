import { useEffect, useState, type ReactNode } from 'react'
import { CheckIcon, CopyIcon, NotepadIcon } from '@phosphor-icons/react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraThreadNotes } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { InfoTip } from '@clara/ui/patterns/info-tip'
import type { ThreadNotesSaveStatus } from '@/features/notes/use-thread-notes'
import { formatCompactAge, formatDateTime } from '@/lib/format'

export const NOTES_ACTION = 'size-6 shrink-0 text-muted-foreground max-md:size-11'

const STATUS_TEXT = 'shrink-0 text-[11px] font-normal'
const DAY = 86_400_000

/** "just now", "5m ago", or a date once it is a week old. */
function savedAge(updatedAt: number): string {
  const age = formatCompactAge(updatedAt)
  if (age === 'now') return 'just now'
  return Date.now() - updatedAt < 6.5 * DAY ? `${age} ago` : age
}

/** Quiet while saves succeed; color and an action only when one needs attention. */
export function NotesStatus({
  status,
  updatedAt,
  onRetry,
  onReview,
}: {
  status: ThreadNotesSaveStatus
  updatedAt: number | null | undefined
  onRetry: () => void
  /** Brings the conflict choices into view. */
  onReview: () => void
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  if (status === 'error') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onRetry}
        aria-label="Not saved. Retry save"
        title="This note isn't saved yet"
        className={`${STATUS_TEXT} mr-1.5 h-auto rounded px-0 py-0 text-destructive outline-none hover:bg-none! hover:text-destructive focus-visible:ring-1 focus-visible:ring-ring max-md:min-h-11`}
      >
        Retry save
      </Button>
    )
  }
  if (status === 'conflict') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onReview}
        className={`${STATUS_TEXT} mr-1.5 h-auto rounded px-0 py-0 text-amber-600 outline-none hover:bg-none! hover:text-amber-600 focus-visible:ring-1 focus-visible:ring-ring max-md:min-h-11 dark:text-amber-400 dark:hover:text-amber-400`}
      >
        Conflict
      </Button>
    )
  }
  if (status === 'saving') {
    return <span className={`${STATUS_TEXT} mr-2.5 text-muted-foreground`}>Saving…</span>
  }
  if (!updatedAt) return null
  return (
    <InfoTip
      label="Last saved"
      className="mr-2.5 shrink-0"
      content={
        <div className="space-y-1">
          <p>Saved {formatDateTime(updatedAt)}</p>
          <p className="text-muted-foreground">Clara saves as you type.</p>
        </div>
      }
    >
      <span className={`${STATUS_TEXT} text-muted-foreground`}>Saved {savedAge(updatedAt)}</span>
    </InfoTip>
  )
}

export function NotesCopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2_000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      toast.error('Could not copy to the clipboard.')
    }
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className={NOTES_ACTION}
      onClick={() => void copy()}
      title="Copy note"
    >
      {copied ? (
        <CheckIcon className="size-3.5 text-emerald-600 max-md:size-5 dark:text-emerald-400" />
      ) : (
        <CopyIcon className="size-3.5 max-md:size-5" />
      )}
      <span className="sr-only" aria-live="polite">
        {copied ? 'Copied' : 'Copy note'}
      </span>
    </Button>
  )
}

/** Both choices drop one version, so show what the other one says first. */
export function NotesConflict({
  latest,
  onUseLatest,
  onKeepMine,
}: {
  latest: ClaraThreadNotes
  onUseLatest: () => void
  onKeepMine: () => void
}) {
  return (
    <div
      role="alert"
      className="mx-3 mt-1 mb-2 shrink-0 space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px]"
    >
      <div className="space-y-0.5">
        <p className="font-medium">This note changed on another device</p>
        <p className="text-muted-foreground">
          {latest.updatedAt ? `Saved there ${savedAge(latest.updatedAt)}. ` : ''}The version you
          don&apos;t pick is lost.
        </p>
      </div>
      {latest.body.trim() ? (
        <p className="line-clamp-4 border-l-2 border-amber-500/40 pl-2 whitespace-pre-wrap wrap-anywhere">
          {latest.body.trim()}
        </p>
      ) : (
        <p className="text-muted-foreground italic">The other version is empty.</p>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button size="xs" variant="secondary" className="max-md:h-11" onClick={onUseLatest}>
          Use the other version
        </Button>
        <Button size="xs" variant="ghost" className="max-md:h-11" onClick={onKeepMine}>
          Keep mine
        </Button>
      </div>
    </div>
  )
}

export function NotesMessage({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
      <NotepadIcon className="size-5 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-[11px] font-medium">{title}</p>
        <p className="text-[10px] break-words text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}
