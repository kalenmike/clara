import { FolderIcon, PlusIcon } from '@phosphor-icons/react'
import { Button } from '../components/button'
import { EmptyState } from './empty-state'

export default function EmptyStateDemo() {
  return (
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
  )
}
