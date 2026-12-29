import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '../components/popover'
import { cn } from '../lib/utils'

const OPEN_DELAY = 300
/** Long enough to cross the gap between the trigger and the tip. */
const CLOSE_DELAY = 150
/** Room a tip needs beside its trigger; below this it opens underneath. */
const SIDE_ROOM = 256

/**
 * Supporting facts for the block it wraps. It opens on mouse hover, on tap, and
 * from the keyboard, following the actual input rather than the screen size.
 * An invisible button covers the block, so keep `children` free of controls.
 */
export function InfoTip({
  label,
  content,
  children,
  className,
}: {
  /** Names the button and the tip for assistive technology. */
  label: string
  content: ReactNode
  children: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<'left' | 'bottom'>('left')
  const anchorRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  // A hovered tip must not take focus from whatever the person is typing in.
  const hovered = useRef(false)

  const change = (next: boolean, byHover = false) => {
    window.clearTimeout(timer.current)
    if (next) {
      hovered.current = byHover
      const left = anchorRef.current?.getBoundingClientRect().left ?? 0
      setSide(left < SIDE_ROOM ? 'bottom' : 'left')
    }
    setOpen(next)
  }

  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    window.clearTimeout(timer.current)
    if (!open) timer.current = window.setTimeout(() => change(true, true), OPEN_DELAY)
  }

  const onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => change(false), CLOSE_DELAY)
  }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Close once the trigger moves. Other scroll areas, such as a streaming
  // transcript, leave the tip alone.
  useEffect(() => {
    if (!open) return
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(anchorRef.current)) setOpen(false)
    }
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => window.removeEventListener('scroll', onScroll, { capture: true })
  }, [open])

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverAnchor asChild>
        <div
          ref={anchorRef}
          data-slot="info-tip"
          className={cn('relative', className)}
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
        >
          {children}
          <PopoverTrigger
            aria-label={label}
            className="absolute -inset-x-1.5 -inset-y-1 rounded-control outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring data-open:bg-foreground/5"
            onClick={(event) => {
              // A click on a hovered tip keeps it open instead of toggling it shut.
              if (open && hovered.current && event.detail > 0) event.preventDefault()
            }}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        side={side}
        align="start"
        sideOffset={10}
        collisionPadding={8}
        aria-label={label}
        className="block w-auto max-w-72 min-w-48 p-3 text-caption"
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onOpenAutoFocus={(event) => {
          if (hovered.current) event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          if (hovered.current) event.preventDefault()
        }}
      >
        {content}
      </PopoverContent>
    </Popover>
  )
}
