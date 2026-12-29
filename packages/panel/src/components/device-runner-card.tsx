import { useEffect, useState } from 'react'
import {
  ArrowClockwiseIcon,
  CircleNotchIcon,
  DotsThreeIcon,
  HardDrivesIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { ClaraHarnessRunnerAction, ClaraHarnessRunnerStatus } from '@clara/api-contract'
import { deviceRunnerTargets, deviceRunnerView } from '../lib/device-runner.ts'
import { formatRelative, formatTimestamp } from '../lib/format.ts'
import type { HarnessDevice } from '../lib/harness-devices.ts'
import { usePeek } from '../lib/peek-context.tsx'
import {
  runnerDetailsStatus,
  type RunnerCaches,
  type RunnerDetails,
} from '../lib/runner-details.ts'
import { epochTime } from '../lib/runners.ts'
import { useDeviceRunner } from '../lib/use-device-runner.ts'
import { useRunnerDetails } from '../lib/use-runner-details.ts'
import { RunnerDialog } from './runner-dialog.tsx'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { ListItem, Text } from '@clara/ui/components/typography'

/**
 * The script runner on one device, sized like an adapter mini card so it sits
 * last in the device's row. Everything beyond a glance lives in the details
 * modal behind the ellipsis, which fetches only when it opens.
 */
export function DeviceRunnerCard({
  device,
  caches,
  active,
  now,
}: {
  device: HarnessDevice
  caches: RunnerCaches
  active: boolean
  now: number
}) {
  const targetIds = deviceRunnerTargets(device).map((harness) => harness.id)
  const runner = useDeviceRunner({ targetIds, active })
  const report = useRunnerDetails(device, caches)
  const [open, setOpen] = useState(false)
  // A hub with no online adapter has no small status route, so its card reads
  // the cached report instead of a poll.
  const fromReport = device.hub !== undefined && targetIds.length === 0
  const { loadDetails } = report

  useEffect(() => {
    if (active && fromReport) loadDetails()
  }, [active, fromReport, loadDetails])

  const { value, error: reportError } = report.details
  const status = fromReport ? reportStatus(value, reportError) : runner.status

  const refresh = () => {
    if (fromReport) loadDetails({ force: true })
    else runner.reload()
  }

  return (
    <>
      <DeviceRunnerCardView
        device={device}
        status={status}
        loading={fromReport ? report.details.loading : runner.loading}
        error={fromReport && reportError !== undefined ? errorMessage(reportError) : runner.error}
        pending={runner.pending}
        now={now}
        onReload={refresh}
        onDetails={() => {
          setOpen(true)
          loadDetails()
        }}
        onAction={(action) => {
          void runner.action(action).then((done) => {
            if (done) report.invalidate()
          })
        }}
      />
      <RunnerDialog
        open={open}
        device={device}
        status={status}
        report={report}
        now={now}
        onClose={() => setOpen(false)}
        onRefresh={() => {
          loadDetails({ force: true })
          if (!fromReport) runner.reload()
        }}
        onStopWorkspace={(path) => {
          void report.stopWorkspace(path).then((done) => {
            if (done && !fromReport) runner.reload()
          })
        }}
      />
    </>
  )
}

function reportStatus(
  details: RunnerDetails | undefined,
  error: unknown
): ClaraHarnessRunnerStatus | undefined {
  if (details) return runnerDetailsStatus(details)
  if (error === undefined) return undefined
  return { state: 'unavailable', enabled: false, workspaces: [] }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function DeviceRunnerCardView({
  device,
  status,
  loading,
  error,
  pending,
  now,
  onReload,
  onDetails,
  onAction,
}: {
  device: HarnessDevice
  status?: ClaraHarnessRunnerStatus
  loading: boolean
  error?: string
  pending?: ClaraHarnessRunnerAction
  now: number
  onReload: () => void
  onDetails: () => void
  onAction: (action: ClaraHarnessRunnerAction) => void
}) {
  const { redact } = usePeek()
  const view = deviceRunnerView(device, status)
  const online = device.hub !== undefined || deviceRunnerTargets(device).length > 0
  const workspaces = status?.workspaces ?? []
  const started = epochTime(status?.startedAt)
  const owner = status?.owner
  const kind = device.harnesses[0]?.kind ?? '<kind>'

  return (
    <ListItem
      className="flex w-full shrink-0 flex-col gap-2 rounded-popover border border-border bg-muted/20 p-2.5 sm:w-[17rem]"
      aria-label={`Runner on ${device.hostname}`}
    >
      <div className="flex items-start gap-2">
        <HardDrivesIcon
          className="mt-0.5 size-5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <Text as="span" variant="caption" weight="medium" className="block truncate">
            Runner
          </Text>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <StatusBadge tone={view.tone}>{view.label}</StatusBadge>
            <Text as="span" variant="micro" font="mono" tone="muted" className="truncate">
              {status?.pid !== undefined ? `pid ${status.pid}` : 'device runner'}
              {owner ? ` · ${owner}` : ''}
            </Text>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-mr-1 -mt-0.5 shrink-0 text-muted-foreground"
          aria-label={`Runner details for ${device.hostname}`}
          title="Runner details"
          onClick={onDetails}
        >
          <DotsThreeIcon className="size-4" weight="bold" aria-hidden="true" />
        </Button>
      </div>

      <Text
        as="div"
        variant="caption"
        tone="muted"
        className="flex h-[2.125rem] items-center rounded-control bg-muted/40 px-2"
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
      </Text>

      <Text
        as="div"
        variant="caption"
        tone="muted"
        className="flex items-center justify-between gap-2"
      >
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
      </Text>

      {error ? (
        <Text variant="micro" className="text-red-700 dark:text-red-300">
          {redact(error)}
        </Text>
      ) : null}

      <RunnerButton
        hostname={device.hostname}
        kind={kind}
        action={view.action}
        hint={view.blocked ?? view.hint}
        running={status?.state === 'running'}
        pending={pending}
        onAction={onAction}
      />
    </ListItem>
  )
}

function RunnerButton({
  hostname,
  kind,
  action,
  hint,
  running,
  pending,
  onAction,
}: {
  hostname: string
  kind: string
  action?: ClaraHarnessRunnerAction
  hint?: string
  running: boolean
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
          {running ? 'Stop' : 'Start'}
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
