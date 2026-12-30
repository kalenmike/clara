import { useEffect, useRef, useState } from 'react'
import { CommandIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'
import { MasterControlDialog } from '@/components/master-control/master-control-dialog'
import {
  isMasterControlShortcut,
  MASTER_CONTROL_YIELD_SELECTOR,
} from '@/features/master-control/master-control'
import { primaryShortcutLabel } from '@/lib/keyboard'

/** Lets any sidebar trigger open the one dialog that the shell owns. */
const OPEN_EVENT = 'clara:open-master-control'

/**
 * Trigger for the sidebar icon row. In the mobile drawer `onBeforeOpen` closes
 * the drawer first, so the dialog replaces it instead of stacking on top.
 */
export function MasterControlButton({ onBeforeOpen }: { onBeforeOpen?: () => void }) {
  const shortcut = primaryShortcutLabel('P')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'flex h-11 w-auto min-w-11 flex-1 items-center justify-center rounded-control text-muted-foreground md:h-8 md:min-w-0',
            'outline-none focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring',
            'hover:state-hover hover:text-foreground'
          )}
          onClick={() => {
            onBeforeOpen?.()
            window.dispatchEvent(new Event(OPEN_EVENT))
          }}
          aria-label={`Master Control (${shortcut})`}
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+P Meta+P"
        >
          <CommandIcon className="size-5 md:size-4" />
          <span className="sr-only">Open Master Control</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">Master Control ({shortcut})</TooltipContent>
    </Tooltip>
  )
}

/** Shortcut, open event, and dialog for the app-wide command panel. */
export function MasterControlHost() {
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

  return open ? <MasterControlDialog onClose={() => setOpen(false)} /> : null
}
