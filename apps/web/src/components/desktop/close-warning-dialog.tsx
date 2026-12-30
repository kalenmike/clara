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
  ending: boolean
  onDontAskAgainChange: (checked: boolean) => void
  onEndAndClose: () => void
  onCloseKeepingRunning: () => void
  onTryAgain: () => void
  onCloseAnyway: () => void
  onCancel: () => void
}

function closeWarningCopy(activeCount: number, remaining: number | null, ending: boolean) {
  const failed = remaining !== null
  const count = remaining !== null ? remaining : activeCount
  const singular = count === 1
  const title = singular
    ? 'End 1 running thread before closing?'
    : `End ${count} running threads before closing?`
  const description = singular
    ? 'This thread is still running on your adapters. It will keep running after Clara closes unless you end it first.'
    : 'These threads are still running on your adapters. They will keep running after Clara closes unless you end them first.'
  const idlePrimary = failed
    ? 'Try again'
    : singular
      ? 'End thread and close'
      : 'End threads and close'
  const primaryLabel = ending ? (failed ? 'Trying again…' : 'Ending threads…') : idlePrimary
  return {
    failed,
    count,
    singular,
    title,
    description,
    primaryLabel,
    secondaryLabel: failed ? 'Close anyway' : 'Close, keep running',
  }
}

export function CloseWarningDialog({
  open = true,
  activeCount,
  remaining,
  dontAskAgain,
  ending,
  onDontAskAgainChange,
  onEndAndClose,
  onCloseKeepingRunning,
  onTryAgain,
  onCloseAnyway,
  onCancel,
}: CloseWarningDialogProps) {
  const copy = closeWarningCopy(activeCount, remaining, ending)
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
        showCloseButton={false}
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
              Turns this warning off in Settings → Preferences.
            </Text>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={ending}>
            Cancel
          </Button>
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
