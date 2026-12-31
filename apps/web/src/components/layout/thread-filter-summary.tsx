import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { threadFilterConditionCount, type ThreadFilter } from '@/features/threads/thread-filter'

/** A compact reminder while a filter narrows the sidebar, with edit and clear actions. */
export function ThreadFilterSummary({
  filter,
  onEdit,
  onClear,
}: {
  filter: ThreadFilter | null
  onEdit: () => void
  onClear: () => void
}) {
  if (filter === null) return null
  const count = threadFilterConditionCount(filter)
  return (
    <div className="mx-3 mb-2 flex shrink-0 items-center gap-2 md:mx-2.5">
      <Text as="span" variant="caption" tone="muted" className="min-w-0 flex-1 truncate">
        {`Filter active · ${count} ${count === 1 ? 'condition' : 'conditions'}`}
      </Text>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto shrink-0 p-0"
        onClick={onEdit}
      >
        Edit
      </Button>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto shrink-0 p-0"
        onClick={onClear}
      >
        Clear
      </Button>
    </div>
  )
}
