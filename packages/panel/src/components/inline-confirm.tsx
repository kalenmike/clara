import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'

/**
 * A destructive confirmation shown in place of the actions it guards. Use it
 * where the surrounding UI can sit inside a native top-layer dialog: a portalled
 * `ConfirmDialog` would paint behind that dialog and could not be reached.
 */
export function InlineConfirm({
  title,
  description,
  confirmLabel,
  pendingLabel,
  pending,
  onCancel,
  onConfirm,
}: {
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div
      role="group"
      aria-label={title}
      className="space-y-2 rounded-popover border border-border p-2.5"
    >
      <div role="alert">
        <Text variant="caption" weight="medium">
          {title}
        </Text>
        <Text variant="caption" tone="muted">
          {description}
        </Text>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending} autoFocus>
          Cancel
        </Button>
        <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
          {pending ? pendingLabel : confirmLabel}
        </Button>
      </div>
    </div>
  )
}
