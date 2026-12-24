import { useEffect, useRef, useState } from 'react'
import { CommandIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { MasterControlDialog } from '@/components/master-control/master-control-dialog'
import {
  isMasterControlShortcut,
  MASTER_CONTROL_YIELD_SELECTOR,
} from '@/features/master-control/master-control'
import { primaryShortcutLabel } from '@/lib/keyboard'

/** Lets the drawer's button open the one dialog that the app header owns. */
const OPEN_EVENT = 'clara:open-master-control'

function MasterControlButton({ className, onClick }: { className?: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('size-11 shrink-0 md:size-8', className)}
      onClick={onClick}
      title={`Master Control (${primaryShortcutLabel('P')})`}
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+P Meta+P"
    >
      <CommandIcon className="size-5 md:size-4" />
      <span className="sr-only">Open Master Control</span>
    </Button>
  )
}

/**
 * Button for the mobile navigation drawer. The drawer closes first, so the
 * dialog replaces it instead of stacking on top.
 */
export function DrawerMasterControlButton({ onCloseDrawer }: { onCloseDrawer?: () => void }) {
  return (
    <MasterControlButton
      onClick={() => {
        onCloseDrawer?.()
        window.dispatchEvent(new Event(OPEN_EVENT))
      }}
    />
  )
}

/** Header button, shortcut, and dialog for the app-wide command panel. */
export function MasterControl({ buttonClassName }: { buttonClassName?: string }) {
  const [open, setOpen] = useState(false)
  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!isMasterControlShortcut(event)) return
      // Claim the key even when yielding, so the print dialog never appears.
      event.preventDefault()
      if (event.repeat) return
      if (openRef.current) {
        setOpen(false)
        return
      }
      if (document.querySelector(MASTER_CONTROL_YIELD_SELECTOR)) return
      setOpen(true)
    }
    const handleOpen = () => setOpen(true)
    window.addEventListener('keydown', handler)
    window.addEventListener(OPEN_EVENT, handleOpen)
    return () => {
      window.removeEventListener('keydown', handler)
      window.removeEventListener(OPEN_EVENT, handleOpen)
    }
  }, [])

  return (
    <>
      <MasterControlButton className={buttonClassName} onClick={() => setOpen(true)} />
      {open && <MasterControlDialog onClose={() => setOpen(false)} />}
    </>
  )
}
