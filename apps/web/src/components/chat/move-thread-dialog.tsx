/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState, type ComponentProps } from 'react'
import type { ClaraProject, ClaraSpace, ClaraThread } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { useMoveThread } from '@/features/threads/use-move-thread'
import { pathBasename, samePath } from '@/lib/path'
import { CheckIcon, SpinnerIcon } from '@phosphor-icons/react'

type MoveLocationCandidate = {
  id: string
  label: string
  directory: string
  online: boolean
  linked: boolean
  current: boolean
  selectable: boolean
  statusText: string
}

type MoveThreadCurrentLocation = {
  directory: string
  label: string
  registered: boolean
  online: boolean
  statusText: string
}

export type MoveLocationOptions = {
  project: ClaraProject | null
  current: MoveThreadCurrentLocation | null
  candidates: MoveLocationCandidate[]
}

function locationStatusText(current: boolean, linked: boolean, online: boolean): string {
  return [
    ...(current ? ['Current'] : []),
    ...(linked ? [] : ['Not linked']),
    online ? 'Online' : 'Offline',
  ].join(' · ')
}

/**
 * The registered locations under the thread's project and harness, plus the
 * thread's current path even when that directory is no longer registered.
 */
export function moveLocationOptions(
  thread: ClaraThread | null | undefined,
  space: ClaraSpace | null | undefined
): MoveLocationOptions {
  if (!thread) return { project: null, current: null, candidates: [] }

  const currentDirectory = thread.location.directory
  const project = thread.projectID
    ? (space?.projects.find((item) => item.id === thread.projectID) ?? null)
    : null
  const harnessID = thread.harnessID
  const projectID = thread.projectID
  const locations =
    project && projectID && harnessID
      ? project.locations.filter(
          (location) => location.projectID === projectID && location.harnessID === harnessID
        )
      : []

  const candidates = locations.map((location): MoveLocationCandidate => {
    const directory = location.canonical ?? location.directory
    const current =
      samePath(location.directory, currentDirectory) ||
      samePath(location.canonical, currentDirectory)
    const selectable = location.linked && location.online && !current
    return {
      id: location.id,
      label: location.label?.trim() || pathBasename(directory) || directory,
      directory,
      online: location.online,
      linked: location.linked,
      current,
      selectable,
      statusText: locationStatusText(current, location.linked, location.online),
    }
  })

  const currentLocation = candidates.find((candidate) => candidate.current)
  const pathLabel = pathBasename(currentDirectory) || currentDirectory || 'Unknown location'
  const current: MoveThreadCurrentLocation = {
    directory: currentDirectory,
    label: currentLocation?.label ?? pathLabel,
    registered: Boolean(currentLocation),
    online: currentLocation?.online ?? false,
    statusText: currentLocation?.statusText ?? 'Current · Unavailable',
  }

  return { project, current, candidates }
}

/**
 * Pick another registered location for a thread, including recovery from a
 * deleted or moved directory that no longer exists on disk.
 */
export function MoveThreadDialog({
  open,
  thread,
  space,
  loading = false,
  onOpenChange,
  onCloseAutoFocus,
}: {
  open: boolean
  thread: ClaraThread | null
  space: ClaraSpace | null | undefined
  loading?: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus']
}) {
  const move = useMoveThread()
  const [selectedID, setSelectedID] = useState('')
  const options = moveLocationOptions(thread, space)
  const pending = move.isPending
  const selected = options.candidates.find(
    (candidate) => candidate.id === selectedID && candidate.selectable
  )
  const hasSelectable = options.candidates.some((candidate) => candidate.selectable)

  useEffect(() => {
    if (open) setSelectedID('')
  }, [open])

  const handleOpenChange = (next: boolean) => {
    if (!next && pending) return
    onOpenChange(next)
  }

  const confirm = () => {
    if (!thread || !selected || pending) return
    move.mutate(
      { threadID: thread.id, directory: selected.directory },
      { onSuccess: () => onOpenChange(false) }
    )
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!pending}
        className="sm:max-w-lg"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Move location</DialogTitle>
          <DialogDescription>
            Move this thread to another location on the same project and harness. Its conversation
            stays intact.
          </DialogDescription>
        </DialogHeader>

        {options.current && (
          <div className="rounded-popover border bg-muted/40 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text as="span" variant="caption" weight="medium" tone="muted">
                Current location
              </Text>
              <Badge
                variant={
                  options.current.registered && options.current.online ? 'secondary' : 'outline'
                }
              >
                {options.current.statusText}
              </Badge>
            </div>
            <Text as="p" weight="medium" className="mt-1 truncate">
              {options.current.label}
            </Text>
            <Text
              as="p"
              variant="micro"
              font="mono"
              tone="muted"
              className="truncate"
              title={options.current.directory}
            >
              {options.current.directory || 'Unknown directory'}
            </Text>
          </div>
        )}

        <div className="space-y-2">
          <Text as="div" variant="caption" weight="medium" tone="muted">
            Project locations on this harness
          </Text>
          {loading ? (
            <Text as="p" variant="caption" tone="muted">
              Loading locations…
            </Text>
          ) : options.candidates.length === 0 ? (
            <Text
              as="p"
              variant="caption"
              tone="muted"
              className="rounded-popover border border-dashed p-3"
            >
              No project location on this thread’s harness is available. Add another location to
              this project or reconnect its harness.
            </Text>
          ) : (
            <>
              <div
                role="radiogroup"
                aria-label="Location"
                className="-mx-1 max-h-[min(55vh,22rem)] space-y-1 overflow-y-auto px-1"
              >
                {options.candidates.map((candidate) => {
                  const active = candidate.id === selected?.id
                  const disabled = !candidate.selectable || pending
                  return (
                    <Button
                      key={candidate.id}
                      type="button"
                      variant="ghost"
                      size="sm"
                      role="radio"
                      aria-checked={active}
                      disabled={disabled}
                      onClick={() => {
                        if (candidate.selectable) setSelectedID(candidate.id)
                      }}
                      className={cn(
                        'flex h-auto w-full items-center justify-start gap-3 rounded-control px-2 py-2 text-left font-normal transition-colors disabled:opacity-60 max-md:min-h-11',
                        active
                          ? 'state-selected text-foreground hover:bg-none!'
                          : 'enabled:hover:state-hover'
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                          <Text as="span" weight="medium" className="truncate">
                            {candidate.label}
                          </Text>
                          <Text as="span" variant="micro" tone="muted">
                            {candidate.statusText}
                          </Text>
                        </span>
                        <Text
                          as="span"
                          variant="micro"
                          font="mono"
                          tone="muted"
                          className="block truncate"
                        >
                          {candidate.directory}
                        </Text>
                      </span>
                      {active && <CheckIcon className="size-4 shrink-0" aria-hidden />}
                    </Button>
                  )
                })}
              </div>
              {!hasSelectable && (
                <Text as="p" variant="caption" tone="muted">
                  No project location on this thread’s harness is available to move to. Add another
                  location to this project or bring its harness online.
                </Text>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="max-md:h-11 max-md:px-4"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="max-md:h-11 max-md:px-4"
            disabled={!selected || pending || loading}
            onClick={confirm}
          >
            {pending && <SpinnerIcon className="size-4 animate-spin" />}
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
