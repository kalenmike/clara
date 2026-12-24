import { useEffect, useRef, useState } from 'react'
import { CommandIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { MasterControlDialog } from '@/components/master-control/master-control-dialog'
import {
  isMasterControlShortcut,
  MASTER_CONTROL_YIELD_SELECTOR,
} from '@/features/master-control/master-control'
import { primaryShortcutLabel } from '@/lib/keyboard'

/** Header button, shortcut, and dialog for the app-wide command panel. */
export function MasterControl() {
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
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 md:size-8"
        onClick={() => setOpen(true)}
        title={`Master Control (${primaryShortcutLabel('P')})`}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+P Meta+P"
      >
        <CommandIcon className="size-5 md:size-4" />
        <span className="sr-only">Open Master Control</span>
      </Button>
      {open && <MasterControlDialog onClose={() => setOpen(false)} />}
    </>
  )
}
