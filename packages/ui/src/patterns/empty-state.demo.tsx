import { FolderIcon, PlusIcon } from '@phosphor-icons/react'
import { Button } from '../components/button'
import { EmptyState } from './empty-state'

export default function EmptyStateDemo() {
  return (
    <div className="space-y-3">
      <EmptyState
        title="No projects yet"
        description="Add a project to start organizing threads in this space."
        icon={<FolderIcon />}
        action={
          <Button size="sm">
            <PlusIcon />
            Add project
          </Button>
        }
      />
      <EmptyState title="No projects yet" />
      <EmptyState description="Projects you add show here." />
    </div>
  )
}
