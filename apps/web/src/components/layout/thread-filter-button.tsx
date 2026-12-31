import { FunnelIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'

export function ThreadFilterButton({
  active,
  onClick,
  disabled = false,
}: {
  active: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="relative size-8 shrink-0 max-md:size-11"
      aria-label="Filter threads"
      title="Filter threads"
      disabled={disabled}
      onClick={onClick}
    >
      <FunnelIcon className="size-5 md:size-4" />
      {active && (
        <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />
      )}
    </Button>
  )
}
