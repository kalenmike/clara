import type { ComponentProps } from 'react'
import { SessionActionDialog } from './session-action-dialog'

type SessionActionDialogProps = ComponentProps<typeof SessionActionDialog>

export function DeleteSessionDialog(props: Omit<SessionActionDialogProps, 'action' | 'pending'>) {
  return <SessionActionDialog action="delete" pending={false} {...props} />
}
