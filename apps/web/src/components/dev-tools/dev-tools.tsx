import { useCallback, useEffect, useState } from 'react'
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
import { cn } from '@clara/ui/lib/utils'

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

const CORNERS = {
  'bottom-left': { label: 'Bottom left', className: 'bottom-2 left-2' },
  'bottom-right': { label: 'Bottom right', className: 'right-2 bottom-2' },
  'top-left': { label: 'Top left', className: 'top-2 left-2' },
  'top-right': { label: 'Top right', className: 'top-2 right-2' },
} as const
type Corner = keyof typeof CORNERS

const CORNER_KEY = 'clara.dev.toolsCorner'

function isCorner(value: string | null): value is Corner {
  return value !== null && Object.hasOwn(CORNERS, value)
}

function readCorner(): Corner {
  try {
    const saved = window.localStorage.getItem(CORNER_KEY)
    return isCorner(saved) ? saved : 'bottom-left'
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
  const [corner, setCorner] = useState(readCorner)
  const [hidden, setHidden] = useState(false)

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
    if (!isCorner(value)) return
    setCorner(value)
    try {
      window.localStorage.setItem(CORNER_KEY, value)
    } catch {
      // Without storage the choice lasts until reload.
    }
  }

  if (hidden) return null

  const label = failed
    ? 'dev info unavailable'
    : info
      ? `${info.name}${info.primary ? ' (primary)' : ''}`
      : 'dev'

  return (
    <Popover onOpenChange={(open) => open && void refresh()}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-clara-dev-tools
          title="Clara developer tools"
          className={cn(
            'fixed z-50 flex max-w-60 items-center gap-1.5 rounded-full border bg-popover px-2.5 py-1 font-mono text-[11px] text-popover-foreground opacity-80 shadow-md transition-opacity hover:opacity-100 focus-visible:opacity-100',
            info?.primary && 'border-amber-500 text-amber-600 dark:text-amber-400',
            CORNERS[corner].className
          )}
        >
          <GitBranchIcon className="size-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="w-80 max-w-[calc(100vw-1rem)]">
        <p className="font-medium">Developer tools</p>
        {failed && (
          <p className="text-xs text-destructive">
            The dev server did not answer.{info && ' These details may be out of date.'}
          </p>
        )}
        {info && <DevInfoDetails info={info} />}
        <div className="flex items-center justify-between gap-2 border-t pt-2.5">
          <Select value={corner} onValueChange={moveTo}>
            <SelectTrigger size="sm" aria-label="Button position">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(CORNERS).map(([value, option]) => (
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
        <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 text-xs break-all">
          {info.root}
        </code>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={copied ? 'Copied' : 'Copy folder path'}
          onClick={() => void copyPath()}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="text-right font-mono break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
