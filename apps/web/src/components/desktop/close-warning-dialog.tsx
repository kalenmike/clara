import { CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import {
  closeWarningBackgroundTotal,
  isAdvisoryCloseWarningWork,
  type CloseWarningCounts,
} from '@/features/desktop/control-close-warning'

export type CloseWarningDialogProps = {
  open?: boolean
  /** Work running when the prompt first opened. */
  initial: CloseWarningCounts
  /** Work still running after a stop attempt, or null before one. */
  remaining: CloseWarningCounts | null
  dontAskAgain: boolean
  /** Work is being stopped by the saved preference, not by a choice here. */
  automatic: boolean
  ending: boolean
  onDontAskAgainChange: (checked: boolean) => void
  onEndAndClose: () => void
  onCloseKeepingRunning: () => void
  onTryAgain: () => void
  onCloseAnyway: () => void
  onCloseAdvisory: () => void
  onCancel: () => void
}

const plural = (count: number, singular: string, pluralNoun: string) =>
  `${count} ${count === 1 ? singular : pluralNoun}`

function workTitle(counts: CloseWarningCounts): string {
  const background = closeWarningBackgroundTotal(counts)
  const parts: string[] = []
  if (counts.threads > 0) parts.push(plural(counts.threads, 'running thread', 'running threads'))
  if (background > 0) parts.push(plural(background, 'background job', 'background jobs'))
  return parts.join(' and ') || 'running work'
}

function workDescription(
  counts: CloseWarningCounts,
  ending: boolean,
  automatic: boolean,
  advisory: boolean
): string {
  const background = closeWarningBackgroundTotal(counts)
  const threads = counts.threads
  const total = threads + background

  if (automatic && ending) {
    if (threads > 0 && background > 0) return 'Clara will close once this work stops.'
    if (threads > 0) {
      return threads === 1
        ? 'Clara will close once this thread stops.'
        : 'Clara will close once these threads stop.'
    }
    return background === 1
      ? 'Clara will close once this background job stops.'
      : 'Clara will close once these background jobs stop.'
  }

  let running: string
  if (threads > 0 && background > 0) {
    running = 'These threads and background jobs are still running on your adapters.'
  } else if (threads > 0) {
    running =
      threads === 1
        ? 'This thread is still running on your adapters.'
        : 'These threads are still running on your adapters.'
  } else {
    running =
      background === 1
        ? 'This background job is still running on your adapters.'
        : 'These background jobs are still running on your adapters.'
  }
  if (advisory) return running

  const choice =
    threads > 0 && background === 0
      ? total === 1
        ? 'Choose whether to end it or leave it running when Clara closes.'
        : 'Choose whether to end them or leave them running when Clara closes.'
      : total === 1
        ? 'Choose whether to stop it or leave it running when Clara closes.'
        : 'Choose whether to stop them or leave them running when Clara closes.'
  return `${running} ${choice}`
}

function remainingAlert(counts: CloseWarningCounts, advisory: boolean): string {
  if (advisory) {
    return `${plural(
      counts.unstoppableBackground,
      'background job',
      'background jobs'
    )} can't be stopped from Clara and will keep running.`
  }
  const parts: string[] = []
  if (counts.threads > 0) parts.push(plural(counts.threads, 'thread', 'threads'))
  const background = closeWarningBackgroundTotal(counts)
  if (background > 0) parts.push(plural(background, 'background job', 'background jobs'))
  const total = counts.threads + background
  const label = parts.join(' and ') || 'Work'
  return `${label} ${total === 1 ? 'is' : 'are'} still running.`
}

function closeWarningCopy(
  initial: CloseWarningCounts,
  remaining: CloseWarningCounts | null,
  ending: boolean,
  automatic: boolean
) {
  const failed = remaining !== null
  const counts = remaining ?? initial
  const advisory = remaining !== null && isAdvisoryCloseWarningWork(remaining)
  const background = closeWarningBackgroundTotal(counts)
  const hasBackground = background > 0
  const singular = counts.threads + background === 1
  const title = `Close Clara with ${workTitle(counts)}?`
  const description = workDescription(counts, ending, automatic, advisory)
  const primaryLabel = advisory
    ? 'Close'
    : ending
      ? failed
        ? 'Trying again…'
        : hasBackground
          ? 'Stopping all work…'
          : singular
            ? 'Ending thread…'
            : 'Ending threads…'
      : failed
        ? 'Try again'
        : hasBackground
          ? 'Stop all'
          : singular
            ? 'End thread'
            : 'End all threads'
  return {
    failed,
    advisory,
    title,
    description,
    primaryLabel,
    secondaryLabel: 'Leave running',
    alert: failed ? remainingAlert(counts, advisory) : null,
  }
}

export function CloseWarningDialog({
  open = true,
  initial,
  remaining,
  dontAskAgain,
  automatic,
  ending,
  onDontAskAgainChange,
  onEndAndClose,
  onCloseKeepingRunning,
  onTryAgain,
  onCloseAnyway,
  onCloseAdvisory,
  onCancel,
}: CloseWarningDialogProps) {
  const copy = closeWarningCopy(initial, remaining, ending, automatic)
  const { failed, advisory } = copy

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || ending) return
        onCancel()
      }}
    >
      <DialogContent
        showCloseButton
        onEscapeKeyDown={(event) => {
          if (ending) event.preventDefault()
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        {copy.alert && (
          <Text as="p" role="alert" variant="caption" tone="destructive">
            {copy.alert}
          </Text>
        )}

        {!automatic && (
          <div className="flex items-start gap-2">
            <Checkbox
              id="close-warning-dont-ask"
              checked={dontAskAgain}
              onCheckedChange={(checked) => onDontAskAgainChange(checked === true)}
              disabled={ending}
            />
            <div className="space-y-0.5">
              <Label htmlFor="close-warning-dont-ask">Don’t ask again</Label>
              <Text variant="caption" tone="muted">
                Remembers the option you choose. Change it in Settings → Preferences.
              </Text>
            </div>
          </div>
        )}

        <DialogFooter className="flex-row flex-wrap justify-end">
          {advisory ? (
            <Button onClick={onCloseAdvisory} disabled={ending} aria-busy={ending || undefined}>
              {ending && <CircleNotchIcon className="size-3.5 animate-spin" />}
              {copy.primaryLabel}
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={failed ? onCloseAnyway : onCloseKeepingRunning}
                disabled={ending}
              >
                {copy.secondaryLabel}
              </Button>
              <Button
                onClick={failed ? onTryAgain : onEndAndClose}
                disabled={ending}
                aria-busy={ending || undefined}
              >
                {ending && <CircleNotchIcon className="size-3.5 animate-spin" />}
                {copy.primaryLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
