import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { ClaraRunningHarness, ClaraRunningTool, ClaraSpace } from '@clara/api-contract'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { RunningDeviceSection } from '@/components/running/running-device-section'
import {
  RunningLocalNoDevice,
  RunningLocalUnavailable,
} from '@/components/running/running-machine-states'
import { RunningToolRow } from '@/components/running/running-tool-row'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import {
  confirmedHarnessIDs,
  runningToolContext,
  selectRunningTools,
  type RunningDevice,
  type RunningMachineScope,
} from '@/features/running/running-tools'
import { useLocalMachine } from '@/features/running/use-local-machine'
import { useRunningTools } from '@/features/running/use-running-tools'
import { addActiveSpace } from '@/features/spaces/active-spaces'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { useActiveSpaces } from '@/features/spaces/use-active-spaces'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'
import { formatRelativeTime } from '@/lib/format'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import { readLastSpace } from '@/lib/storage'
import { ConnectedProviders } from '@/providers/connected-providers'
import { ArrowsClockwiseIcon, SpinnerIcon, TerminalWindowIcon } from '@phosphor-icons/react'

export function RunningPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <RunningScreen />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function RunningScreen() {
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const spaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spacesQuery.data]
  )
  const currentSpace = useMemo(
    () => resolveActiveSpace(spaces, undefined, readLastSpace()),
    [spaces]
  )
  const { spaceIDs: activeSpaceIDs } = useActiveSpaces(
    spaces,
    currentSpace?.id ?? null,
    spacesQuery.isSuccess
  )
  const pinnedSpaceIDs = useMemo(
    () => (currentSpace ? addActiveSpace(activeSpaceIDs, currentSpace.id) : activeSpaceIDs),
    [activeSpaceIDs, currentSpace]
  )
  const runningQuery = useRunningTools(pinnedSpaceIDs, spacesQuery.isSuccess)
  const localMachine = useLocalMachine(runningQuery.data)
  const [scope, setScope] = useState<RunningMachineScope>('local')
  const [includeTools, setIncludeTools] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [])

  const response = runningQuery.data
  const tools = useMemo(() => response?.data ?? [], [response])
  const harnesses = useMemo(() => response?.harnesses ?? [], [response])
  const spacesByID = useMemo(
    () => new Map<string, ClaraSpace>(spaces.map((space) => [space.id, space] as const)),
    [spaces]
  )
  const localHostname = localMachine.status === 'ready' ? localMachine.hostname : undefined
  const selection = useMemo(
    () =>
      selectRunningTools(response, {
        scope,
        includeTools,
        ...(localHostname ? { localHostname } : {}),
      }),
    [includeTools, localHostname, response, scope]
  )
  const live = useMemo(() => confirmedHarnessIDs(harnesses), [harnesses])
  const visibleCommandCount = selection.active.filter(
    (tool) => tool.kind === 'command' && live.has(tool.harnessID)
  ).length
  const hasHiddenTools = !includeTools && selection.hasNonShellTools
  const failingHarnesses = harnesses.filter(
    (harness) => harness.online && !harness.ok && harness.message
  )
  const pending = spacesQuery.isLoading || archivedQuery.isLoading
  const initialError = runningQuery.isError && tools.length === 0
  const contentLoading =
    localMachine.status === 'loading' || (runningQuery.isLoading && response === undefined)

  const description =
    scope === 'local'
      ? 'Live commands and tool calls on this machine in your pinned Spaces.'
      : 'Live commands and tool calls on remote devices in your pinned Spaces.'

  return (
    <PageShell
      title="Running"
      description={description}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => runningQuery.refresh.mutate()}
          disabled={
            pinnedSpaceIDs.length === 0 || runningQuery.isFetching || runningQuery.refresh.isPending
          }
        >
          {runningQuery.isFetching || runningQuery.refresh.isPending ? (
            <SpinnerIcon className="size-3.5 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3.5" />
          )}
          Refresh
        </Button>
      }
    >
      {pending ? (
        <RunningSkeleton />
      ) : !currentSpace ? (
        <NoSpaces />
      ) : initialError ? (
        <RunningError
          message={errorMessage(runningQuery.error)}
          onRetry={() => void runningQuery.refetch()}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <ScopeToggle scope={scope} onScope={setScope} />
              <ToolToggle includeTools={includeTools} onTools={setIncludeTools} />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary" className="tabular-nums">
                {visibleCommandCount} running
              </Badge>
              {selection.waiting.length > 0 ? (
                <Badge variant="outline" className="tabular-nums">
                  {selection.waiting.length} waiting
                </Badge>
              ) : null}
            </div>
          </div>

          {runningQuery.isError && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Could not refresh running activity. Showing the last result.{' '}
              <button className="underline" onClick={() => void runningQuery.refetch()}>
                Retry
              </button>
            </div>
          )}

          {failingHarnesses.length > 0 && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Some running activity could not be refreshed:{' '}
              {failingHarnesses.map((harness) => harness.label).join(', ')}. Live events still
              apply; rows from these harnesses may be incomplete.
            </div>
          )}

          {contentLoading ? (
            <RunningLoading
              label={
                localMachine.status === 'loading'
                  ? 'Checking this machine…'
                  : 'Loading running activity…'
              }
            />
          ) : scope === 'local' && localMachine.status === 'unavailable' ? (
            <RunningLocalUnavailable onShowRemote={() => setScope('remote')} />
          ) : (
            <>
              {selection.waiting.length > 0 && (
                <WaitingSection
                  tools={selection.waiting}
                  harnesses={harnesses}
                  spacesByID={spacesByID}
                  deviceByHarnessID={selection.deviceByHarnessID}
                  includeDeviceName={scope === 'remote'}
                  now={now}
                />
              )}

              {scope === 'local' && localMachine.status === 'ready' ? (
                <LocalRunning
                  hostname={localMachine.hostname}
                  devices={selection.devices}
                  active={selection.active}
                  deviceByHarnessID={selection.deviceByHarnessID}
                  harnesses={harnesses}
                  spacesByID={spacesByID}
                  hasHiddenTools={hasHiddenTools}
                  waiting={selection.waiting.length > 0}
                  onShowTools={() => setIncludeTools(true)}
                  onShowRemote={() => setScope('remote')}
                  now={now}
                />
              ) : (
                <RemoteRunning
                  devices={selection.devices}
                  active={selection.active}
                  deviceByHarnessID={selection.deviceByHarnessID}
                  harnesses={harnesses}
                  spacesByID={spacesByID}
                  hasHiddenTools={hasHiddenTools}
                  waiting={selection.waiting.length > 0}
                  onShowTools={() => setIncludeTools(true)}
                  now={now}
                />
              )}

              {response && (selection.active.length > 0 || selection.waiting.length > 0) && (
                <p className="text-[11px] text-muted-foreground">
                  Updated {formatRelativeTime(runningQuery.dataUpdatedAt)}
                </p>
              )}
            </>
          )}
        </>
      )}
    </PageShell>
  )
}

function ScopeToggle({
  scope,
  onScope,
}: {
  scope: RunningMachineScope
  onScope: (scope: RunningMachineScope) => void
}) {
  const options: Array<{ value: RunningMachineScope; label: string }> = [
    { value: 'local', label: 'Local' },
    { value: 'remote', label: 'Remote' },
  ]
  return (
    <div role="group" aria-label="Running scope" className="inline-flex rounded-md border p-0.5">
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={scope === option.value ? 'secondary' : 'ghost'}
          className="h-7 px-2.5 text-xs"
          aria-pressed={scope === option.value}
          onClick={() => onScope(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

function ToolToggle({
  includeTools,
  onTools,
}: {
  includeTools: boolean
  onTools: (include: boolean) => void
}) {
  return (
    <div role="group" aria-label="Tool kind" className="inline-flex rounded-md border p-0.5">
      <Button
        type="button"
        size="sm"
        variant={!includeTools ? 'secondary' : 'ghost'}
        className="h-7 px-2.5 text-xs"
        aria-pressed={!includeTools}
        onClick={() => onTools(false)}
      >
        Commands
      </Button>
      <Button
        type="button"
        size="sm"
        variant={includeTools ? 'secondary' : 'ghost'}
        className="h-7 px-2.5 text-xs"
        aria-pressed={includeTools}
        onClick={() => onTools(true)}
      >
        All tools
      </Button>
    </div>
  )
}

function LocalRunning({
  hostname,
  devices,
  active,
  deviceByHarnessID,
  harnesses,
  spacesByID,
  hasHiddenTools,
  waiting,
  onShowTools,
  onShowRemote,
  now,
}: {
  hostname: string
  devices: readonly RunningDevice[]
  active: readonly ClaraRunningTool[]
  deviceByHarnessID: ReadonlyMap<string, RunningDevice>
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  hasHiddenTools: boolean
  waiting: boolean
  onShowTools: () => void
  onShowRemote: () => void
  now: number
}) {
  if (devices.length === 0) {
    return <RunningLocalNoDevice hostname={hostname} onShowRemote={onShowRemote} />
  }

  return (
    <div className="space-y-4">
      {devices.map((device) => (
        <RunningDeviceSection
          key={device.key}
          device={device}
          tools={toolsForDevice(active, deviceByHarnessID, device)}
          harnesses={harnesses}
          spacesByID={spacesByID}
          now={now}
        />
      ))}
      {active.length === 0 && !waiting ? (
        <RunningEmpty scope="local" hasHiddenTools={hasHiddenTools} onShowTools={onShowTools} />
      ) : null}
    </div>
  )
}

function RemoteRunning({
  devices,
  active,
  deviceByHarnessID,
  harnesses,
  spacesByID,
  hasHiddenTools,
  waiting,
  onShowTools,
  now,
}: {
  devices: readonly RunningDevice[]
  active: readonly ClaraRunningTool[]
  deviceByHarnessID: ReadonlyMap<string, RunningDevice>
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  hasHiddenTools: boolean
  waiting: boolean
  onShowTools: () => void
  now: number
}) {
  if (devices.length === 0) {
    return (
      <RunningEmpty scope="remote" hasHiddenTools={false} onShowTools={onShowTools} noDevices />
    )
  }

  return (
    <div className="space-y-5">
      {devices.map((device) => (
        <RunningDeviceSection
          key={device.key}
          device={device}
          tools={toolsForDevice(active, deviceByHarnessID, device)}
          harnesses={harnesses}
          spacesByID={spacesByID}
          now={now}
          showEmptyText
        />
      ))}
      {active.length === 0 && !waiting && hasHiddenTools ? (
        <RunningEmpty scope="remote" hasHiddenTools onShowTools={onShowTools} />
      ) : null}
    </div>
  )
}

function toolsForDevice(
  tools: readonly ClaraRunningTool[],
  deviceByHarnessID: ReadonlyMap<string, RunningDevice>,
  device: RunningDevice
): ClaraRunningTool[] {
  return tools.filter((tool) => deviceByHarnessID.get(tool.harnessID)?.key === device.key)
}

function WaitingSection({
  tools,
  harnesses,
  spacesByID,
  deviceByHarnessID,
  includeDeviceName,
  now,
}: {
  tools: readonly ClaraRunningTool[]
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  deviceByHarnessID: ReadonlyMap<string, RunningDevice>
  includeDeviceName: boolean
  now: number
}) {
  return (
    <section aria-label="Waiting for you" className="space-y-2">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Waiting for you</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Approvals pause these calls, so they are not running yet.
        </p>
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        <ul className="divide-y">
          {tools.map((tool) => {
            const deviceName = includeDeviceName
              ? deviceByHarnessID.get(tool.harnessID)?.hostname
              : undefined
            return (
              <RunningToolRow
                key={`${tool.thread.id}:${tool.id}`}
                tool={tool}
                harnesses={harnesses}
                now={now}
                context={runningToolContext(tool, spacesByID, deviceName)}
              />
            )
          })}
        </ul>
      </Card>
    </section>
  )
}

function RunningEmpty({
  scope,
  hasHiddenTools,
  onShowTools,
  noDevices = false,
}: {
  scope: RunningMachineScope
  hasHiddenTools: boolean
  onShowTools: () => void
  noDevices?: boolean
}) {
  if (noDevices) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
        <TerminalWindowIcon className="size-6 text-muted-foreground" />
        <h2 className="mt-3 text-sm font-semibold">No online remote devices</h2>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">
          No adapters on other machines are online in your pinned Spaces. Remote devices appear here
          when they connect.
        </p>
      </div>
    )
  }

  const location = scope === 'local' ? 'this machine' : 'remote devices'
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">
        {hasHiddenTools ? 'No commands are running' : 'Nothing is running'}
      </h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        {hasHiddenTools
          ? `Other tools are active on ${location} in your pinned Spaces.`
          : `Commands and tool calls appear here while they run on ${location} in your pinned Spaces.`}
      </p>
      {hasHiddenTools ? (
        <Button size="sm" variant="outline" className="mt-4" onClick={onShowTools}>
          Show all tools
        </Button>
      ) : null}
    </div>
  )
}

function RunningLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-xs text-muted-foreground"
    >
      <SpinnerIcon className="size-3.5 shrink-0 animate-spin" />
      {label}
    </div>
  )
}

function NoSpaces() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">No Spaces yet</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        Open a Space from Chat to see the commands running in its Projects.
      </p>
      <Button asChild size="sm" variant="outline" className="mt-4">
        <Link to="/">Go to Chat</Link>
      </Button>
      <Link
        to={SETTINGS_SPACES_PATH}
        className="mt-2 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
      >
        Manage Spaces
      </Link>
    </div>
  )
}

function RunningSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  )
}

function RunningError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <h2 className="text-sm font-semibold">Running activity could not be loaded</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{message}</p>
      <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}
