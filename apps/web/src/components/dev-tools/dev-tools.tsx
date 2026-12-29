import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { CheckIcon, CopyIcon, GitBranchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@clara/ui/components/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  InlineCode,
  Text,
} from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { POSITIONS, isPosition, nearestPosition, type Position } from './positions'

/** Served by the `clara-dev-info` plugin in `vite.config.ts`. */
export type DevInfo = {
  root: string
  name: string
  primary: boolean
  branch: string | null
  commit: string | null
  changedFiles: number | null
  startedAt: string
}

const POSITION_KEY = 'clara.dev.toolsCorner'

/** Movement below this many pixels is still a click. */
const DRAG_THRESHOLD = 5

function readPosition(): Position {
  try {
    const saved = window.localStorage.getItem(POSITION_KEY)
    return isPosition(saved) ? saved : 'bottom-left'
  } catch {
    return 'bottom-left'
  }
}

async function fetchDevInfo(): Promise<DevInfo> {
  const response = await fetch('/__clara/dev-info')
  if (!response.ok) throw new Error(`Dev info returned ${response.status}`)
  return (await response.json()) as DevInfo
}

/**
 * Developer-only tools, rendered beside the app rather than inside it so they
 * survive an app crash. Keep them free of app providers and state.
 */
export function DevTools() {
  const [info, setInfo] = useState<DevInfo | null>(null)
  const [failed, setFailed] = useState(false)
  const [position, setPosition] = useState(readPosition)
  const [hidden, setHidden] = useState(false)
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)

  const refresh = useCallback(async () => {
    try {
      setInfo(await fetchDevInfo())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const moveTo = (value: string) => {
    if (!isPosition(value)) return
    setPosition(value)
    try {
      window.localStorage.setItem(POSITION_KEY, value)
    } catch {
      // Without storage the choice lasts until reload.
    }
  }

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    dragged.current = false
    if (event.button !== 0 || !event.isPrimary) return
    dragStart.current = { x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const drag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!dragStart.current || !event.isPrimary) return
    const x = event.clientX - dragStart.current.x
    const y = event.clientY - dragStart.current.y
    if (!dragged.current && Math.hypot(x, y) < DRAG_THRESHOLD) return
    dragged.current = true
    setOpen(false)
    setOffset({ x, y })
  }

  const drop = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary) return
    if (dragStart.current && dragged.current) {
      moveTo(
        nearestPosition(
          { x: event.clientX, y: event.clientY },
          { width: window.innerWidth, height: window.innerHeight }
        )
      )
    }
    cancelDrag()
  }

  const cancelDrag = () => {
    dragStart.current = null
    setOffset(null)
  }

  if (hidden) return null

  const label = failed
    ? 'dev info unavailable'
    : info
      ? `${info.name}${info.primary ? ' (primary)' : ''}`
      : 'dev'

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) void refresh()
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-clara-dev-tools
          title="Clara developer tools (drag to move)"
          style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}
          onPointerDown={startDrag}
          onPointerMove={drag}
          onPointerUp={drop}
          onPointerCancel={cancelDrag}
          onClick={(event) => {
            // Releasing a drag also clicks; preventing it keeps the panel closed.
            if (dragged.current) event.preventDefault()
            dragged.current = false
          }}
          className={cn(
            'fixed z-50 flex h-auto touch-none select-none max-w-60 items-center gap-1.5 rounded-control border border-border bg-popover px-2.5 py-1 font-mono text-popover-foreground opacity-80 shadow-md transition-opacity hover:bg-none! hover:opacity-100 aria-expanded:bg-none! focus-visible:opacity-100',
            info?.primary && 'border-amber-500 text-amber-600 dark:text-amber-400',
            POSITIONS[position].className,
            offset && 'cursor-grabbing opacity-100'
          )}
        >
          <GitBranchIcon className="size-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent collisionPadding={8} className="w-80 max-w-[calc(100vw-1rem)]">
        <Text as="p" weight="medium">
          Developer tools
        </Text>
        {failed && (
          <Text as="p" variant="caption" tone="destructive">
            The dev server did not answer.{info && ' These details may be out of date.'}
          </Text>
        )}
        {info && <DevInfoDetails info={info} />}
        <div className="flex items-center justify-between gap-2 border-t pt-2.5">
          <Select value={position} onValueChange={moveTo}>
            <SelectTrigger size="sm" aria-label="Button position">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(POSITIONS).map(([value, option]) => (
                <SelectItem key={value} value={value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" onClick={() => setHidden(true)}>
            Hide until reload
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function DevInfoDetails({ info }: { info: DevInfo }) {
  const [copied, setCopied] = useState(false)

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(info.root)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be denied; the button simply stays unchanged.
    }
  }

  const rows = [
    ['Checkout', info.primary ? 'Primary checkout' : 'Worktree'],
    ['Branch', info.branch ?? (info.commit ? 'Detached HEAD' : 'Unknown')],
    ['Commit', info.commit ?? 'Unknown'],
    ['Uncommitted files', info.changedFiles ?? 'Unknown'],
    ['Server started', new Date(info.startedAt).toLocaleString()],
  ] as const

  return (
    <>
      <div className="flex items-start gap-1.5">
        <InlineCode className="min-w-0 flex-1 rounded-trace bg-muted px-2 py-1 break-all">
          {info.root}
        </InlineCode>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={copied ? 'Copied' : 'Copy folder path'}
          onClick={() => void copyPath()}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
      <DescriptionList className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <DescriptionTerm className="text-muted-foreground">
              <Text as="span" variant="caption">
                {term}
              </Text>
            </DescriptionTerm>
            <DescriptionDetails className="text-right font-mono break-all">
              <Text as="span" variant="caption" font="mono">
                {value}
              </Text>
            </DescriptionDetails>
          </div>
        ))}
      </DescriptionList>
    </>
  )
}
