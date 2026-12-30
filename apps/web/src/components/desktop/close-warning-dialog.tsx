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

export type CloseWarningDialogProps = {
  open?: boolean
  activeCount: number
  remaining: number | null
  dontAskAgain: boolean
  /** Threads are being ended by the saved preference, not by a choice here. */
  automatic: boolean
  ending: boolean
  onDontAskAgainChange: (checked: boolean) => void
  onEndAndClose: () => void
  onCloseKeepingRunning: () => void
  onTryAgain: () => void
  onCloseAnyway: () => void
  onCancel: () => void
}

function closeWarningCopy(
  activeCount: number,
  remaining: number | null,
  ending: boolean,
  automatic: boolean
) {
  const failed = remaining !== null
  const count = remaining !== null ? remaining : activeCount
  const singular = count === 1
  const title = singular
    ? 'Close Clara with 1 running thread?'
    : `Close Clara with ${count} running threads?`
  const choice = singular
    ? 'This thread is still running on your adapters. Choose whether to end it or leave it running when Clara closes.'
    : 'These threads are still running on your adapters. Choose whether to end them or leave them running when Clara closes.'
  const progress = singular
    ? 'Clara will close once this thread stops.'
    : 'Clara will close once these threads stop.'
  const description = automatic && ending ? progress : choice
  const idlePrimary = failed ? 'Try again' : singular ? 'End thread' : 'End all threads'
  const primaryLabel = ending
    ? failed
      ? 'Trying again…'
      : singular
        ? 'Ending thread…'
        : 'Ending threads…'
    : idlePrimary
  return {
    failed,
    count,
    singular,
    title,
    description,
    primaryLabel,
    secondaryLabel: 'Leave running',
  }
}

export function CloseWarningDialog({
  open = true,
  activeCount,
  remaining,
  dontAskAgain,
  automatic,
  ending,
  onDontAskAgainChange,
  onEndAndClose,
  onCloseKeepingRunning,
  onTryAgain,
  onCloseAnyway,
  onCancel,
}: CloseWarningDialogProps) {
  const copy = closeWarningCopy(activeCount, remaining, ending, automatic)
  const { failed, count, singular } = copy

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

        {failed && (
          <Text as="p" role="alert" variant="caption" tone="destructive">
            {singular ? '1 thread is still running.' : `${count} threads are still running.`}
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
