import type { ComponentProps } from 'react'
import { SessionActionDialog } from './session-action-dialog'

type SessionActionDialogProps = ComponentProps<typeof SessionActionDialog>

export function DeleteSessionDialog({
  deleting,
  ...props
}: Omit<SessionActionDialogProps, 'action' | 'pending'> & { deleting: boolean }) {
  return <SessionActionDialog action="delete" pending={deleting} {...props} />
}
