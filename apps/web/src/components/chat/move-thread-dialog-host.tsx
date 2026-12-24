import { useEffect, useRef, useState } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { MoveThreadDialog } from '@/components/chat/move-thread-dialog'
import { useSpace } from '@/features/spaces/use-spaces'
import { onMoveThreadRequest } from '@/features/threads/move-thread-request'

/**
 * The app's one Move location dialog. It lives in the shell so a failed
 * recovery can open it while the right panel is closed or on another page.
 */
export function MoveThreadDialogHost() {
  const [thread, setThread] = useState<ClaraThread | null>(null)
  const [open, setOpen] = useState(false)
  const openerRef = useRef<Element | null>(null)
  const { space, isLoading } = useSpace(thread?.spaceID)

  useEffect(
    () =>
      onMoveThreadRequest((requested) => {
        openerRef.current = document.activeElement
        setThread(requested)
        setOpen(true)
      }),
    []
  )

  return (
    <MoveThreadDialog
      open={open}
      thread={thread}
      space={space}
      loading={isLoading}
      onOpenChange={setOpen}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        if (openerRef.current instanceof HTMLElement) openerRef.current.focus()
      }}
    />
  )
}
