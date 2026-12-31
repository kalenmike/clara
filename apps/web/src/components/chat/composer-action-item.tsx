import { FloppyDiskIcon, PlayIcon, QueueIcon } from '@phosphor-icons/react'
import { DropdownMenuItem } from '@clara/ui/components/dropdown-menu'
import { Text } from '@clara/ui/components/typography'
import type { ComposerAction } from '@/features/chat/composer-actions'

export function ComposerActionItem({
  action,
  hasText,
  modelReady,
  starting,
  onStartPlan,
  onSaveDraft,
  onQueue,
}: {
  action: ComposerAction
  hasText: boolean
  modelReady: boolean
  starting: boolean
  onStartPlan: () => void
  onSaveDraft: () => void
  onQueue: () => void
}) {
  if (action === 'start-plan') {
    return (
      <DropdownMenuItem onSelect={onStartPlan} disabled={starting || !modelReady}>
        {starting ? (
          <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <PlayIcon className="size-3.5" />
        )}
        <span className="flex-1">Start work</span>
        <Text as="span" variant="micro" tone="muted">
          {hasText ? 'with message' : 'from plan'}
        </Text>
      </DropdownMenuItem>
    )
  }
  if (action === 'save-draft') {
    return (
      <DropdownMenuItem onSelect={onSaveDraft}>
        <FloppyDiskIcon className="size-3.5" />
        <span className="flex-1">Save as draft</span>
        <Text as="span" variant="micro" tone="muted">
          no reply
        </Text>
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenuItem onSelect={onQueue} disabled={!modelReady}>
      <QueueIcon className="size-3.5" />
      <span className="flex-1">Send as queued</span>
      <Text as="span" variant="micro" tone="muted">
        after this run
      </Text>
    </DropdownMenuItem>
  )
}
