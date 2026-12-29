'use client'

import * as React from 'react'

/**
 * Native top-layer dialog for flows that must sit above portalled surfaces.
 * Prefer the shared `Dialog` for ordinary modals; use this only when the
 * browser top layer is required (for example, selects mounted inside a modal).
 */
function NativeDialog({
  open,
  onOpenChange,
  onCancel,
  onMouseDown,
  children,
  ...props
}: Omit<React.ComponentProps<'dialog'>, 'open'> & {
  open: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const dialogRef = React.useRef<HTMLDialogElement | null>(null)
  const forwardedRef = props.ref
  const setRef = React.useCallback(
    (node: HTMLDialogElement | null) => {
      dialogRef.current = node
      if (typeof forwardedRef === 'function') forwardedRef(node)
      else if (forwardedRef) forwardedRef.current = node
    },
    [forwardedRef]
  )

  React.useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  if (!open) return null

  return (
    <dialog
      {...props}
      ref={setRef}
      onCancel={(event) => {
        if (onCancel) {
          onCancel(event)
          return
        }
        event.preventDefault()
        onOpenChange?.(false)
      }}
      onMouseDown={(event) => {
        if (onMouseDown) {
          onMouseDown(event)
          return
        }
        if (event.target === dialogRef.current) onOpenChange?.(false)
      }}
    >
      {children}
    </dialog>
  )
}

export { NativeDialog }
