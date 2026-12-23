import { ArrowClockwiseIcon, CircleNotchIcon, HardDrivesIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { ClaraHarnessRunnerAction, ClaraHarnessRunnerStatus } from '@clara/api-contract'
import { deviceRunnerTargets, deviceRunnerView } from '../lib/device-runner.ts'
import { formatRelative, formatTimestamp } from '../lib/format.ts'
import type { HarnessDevice } from '../lib/harness-devices.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { epochTime } from '../lib/runners.ts'
import { useDeviceRunner } from '../lib/use-device-runner.ts'
import { Badge } from './primitives.tsx'

/**
 * The script runner on one device, sized like an adapter mini card so it sits
 * last in the device's row. The hub's own runner keeps its separate card.
 */
export function DeviceRunnerCard({
  device,
  active,
  now,
}: {
  device: HarnessDevice
  active: boolean
  now: number
}) {
  const targetIds = deviceRunnerTargets(device).map((harness) => harness.id)
  const runner = useDeviceRunner({ targetIds, active })
  return (
    <DeviceRunnerCardView
      device={device}
      status={runner.status}
      loading={runner.loading}
      error={runner.error}
      pending={runner.pending}
      now={now}
      onReload={runner.reload}
      onAction={(action) => void runner.action(action)}
    />
  )
}

export function DeviceRunnerCardView({
  device,
  status,
  loading,
  error,
  pending,
  now,
  onReload,
  onAction,
}: {
  device: HarnessDevice
  status?: ClaraHarnessRunnerStatus
  loading: boolean
  error?: string
  pending?: ClaraHarnessRunnerAction
  now: number
  onReload: () => void
  onAction: (action: ClaraHarnessRunnerAction) => void
}) {
  const { redact } = usePeek()
  const view = deviceRunnerView(device, status)
  const online = deviceRunnerTargets(device).length > 0
  const workspaces = status?.workspaces ?? []
  const started = epochTime(status?.startedAt)
  const owner = status?.owner
  const kind = device.harnesses[0]?.kind ?? '<kind>'

  return (
    <li
      className="flex w-full shrink-0 flex-col gap-2 rounded-md border border-border bg-muted/20 p-2.5 text-xs sm:w-[17rem]"
      aria-label={`Runner on ${device.hostname}`}
    >
      <div className="flex items-start gap-2">
        <HardDrivesIcon
          className="mt-0.5 size-5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <span className="block truncate font-medium">Runner</span>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <Badge tone={view.tone}>{view.label}</Badge>
            <span className="truncate font-mono text-[10px] text-muted-foreground">
              {status?.pid !== undefined ? `pid ${status.pid}` : 'device runner'}
              {owner ? ` · ${owner}` : ''}
            </span>
          </div>
        </div>
      </div>

      <div
        className="flex h-[2.125rem] items-center rounded bg-muted/40 px-2 text-[11px] text-muted-foreground"
        title={workspaces.length > 0 ? redact(workspaces.join('\n')) : view.hint}
      >
        <span className="line-clamp-2">
          {workspaces.length > 0
            ? `${workspaces.length} ${workspaces.length === 1 ? 'workspace' : 'workspaces'}${
                status?.consumers !== undefined
                  ? ` · ${status.consumers} ${status.consumers === 1 ? 'consumer' : 'consumers'}`
                  : ''
              }`
            : (view.hint ?? 'No workspaces')}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate" title={started ? formatTimestamp(started) : undefined}>
          {started ? `Started · ${formatRelative(started, now)}` : 'Not running'}
        </span>
        {online ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-muted-foreground"
            title="Refresh the runner status"
            aria-label={`Refresh the runner status for ${device.hostname}`}
            onClick={onReload}
            disabled={loading || pending !== undefined}
          >
            {loading ? (
              <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowClockwiseIcon className="size-3" aria-hidden="true" />
            )}
          </Button>
        ) : null}
      </div>

      {error ? <p className="text-[10px] text-red-700 dark:text-red-300">{redact(error)}</p> : null}

      <RunnerButton
        hostname={device.hostname}
        kind={kind}
        action={view.action}
        hint={view.hint}
        pending={pending}
        onAction={onAction}
      />
    </li>
  )
}

function RunnerButton({
  hostname,
  kind,
  action,
  hint,
  pending,
  onAction,
}: {
  hostname: string
  kind: string
  action?: ClaraHarnessRunnerAction
  hint?: string
  pending?: ClaraHarnessRunnerAction
  onAction: (action: ClaraHarnessRunnerAction) => void
}) {
  if (pending) {
    return (
      <Button type="button" variant="outline" size="xs" className="w-full" disabled>
        <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
        {pending === 'start' ? 'Starting…' : 'Stopping…'}
      </Button>
    )
  }

  if (!action) {
    return (
      <span
        className="block"
        title={hint ?? `Run "clara-adapter-${kind} runner start|stop" on the machine that runs it.`}
      >
        <Button type="button" variant="outline" size="xs" className="w-full" disabled>
          Start
        </Button>
      </span>
    )
  }

  const label = action === 'start' ? 'Start' : 'Stop'
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      className="w-full"
      aria-label={`${label} the runner on ${hostname}`}
      title={
        action === 'start'
          ? 'Let every adapter on this device ask for the runner again.'
          : 'Release the runner for every adapter on this device.'
      }
      onClick={() => onAction(action)}
    >
      {label}
    </Button>
  )
}
