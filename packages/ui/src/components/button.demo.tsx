import { ArrowRightIcon, PlusIcon, SpinnerGapIcon } from '@phosphor-icons/react'
import { Button } from './button'

export default function ButtonDemo() {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button>Create thread</Button>
        <Button variant="secondary">Duplicate</Button>
        <Button variant="outline">Cancel</Button>
        <Button variant="ghost">Dismiss</Button>
        <Button variant="destructive">Delete</Button>
        <Button variant="link">View details</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs">Extra small</Button>
        <Button size="sm">Small</Button>
        <Button>Default</Button>
        <Button size="lg">Large</Button>
        <Button size="icon" aria-label="Add project">
          <PlusIcon />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline">
          Continue
          <ArrowRightIcon data-icon="inline-end" />
        </Button>
        <Button disabled>
          <SpinnerGapIcon className="animate-spin" />
          Saving
        </Button>
      </div>
    </div>
  )
}
