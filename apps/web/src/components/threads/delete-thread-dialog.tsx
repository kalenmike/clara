import type { ComponentProps } from 'react'
import { ThreadActionDialog } from './thread-action-dialog'

type ThreadActionDialogProps = ComponentProps<typeof ThreadActionDialog>

export function DeleteThreadDialog(props: Omit<ThreadActionDialogProps, 'action' | 'pending'>) {
  return <ThreadActionDialog action="delete" pending={false} {...props} />
}
