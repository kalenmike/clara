import { Text } from '@clara/ui/components/typography'
import { PencilSimpleIcon } from '@phosphor-icons/react'

export function DraftThreadView({ hasDraft }: { hasDraft: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="flex size-12 items-center justify-center rounded-popover border bg-card">
        <PencilSimpleIcon className="size-5 text-muted-foreground" />
      </div>
      <div data-rain="swipe" className="max-w-sm">
        <Text as="p" weight="medium">
          {hasDraft ? 'Draft in progress' : 'New message'}
        </Text>
        <Text as="p" variant="caption" tone="muted" className="mt-1">
          {hasDraft
            ? 'Your text is saved in this browser. Continue in the composer below.'
            : 'Write the first message in the composer below. Use / for commands or @ to reference files and agents.'}
        </Text>
      </div>
    </div>
  )
}
