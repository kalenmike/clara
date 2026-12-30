import { HardDrivesIcon } from '@phosphor-icons/react'
import { ClaraApiError } from '@clara/api-client'
import type {
  ClaraHarnessRunnerStatus,
  ClaraRunnerConsumer,
  ClaraRunnerEngine,
  ClaraRunnerSnapshot,
} from '@clara/api-contract'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { deviceRunnerView } from '../lib/device-runner.ts'
import { formatDuration } from '../lib/format.ts'
import type { HarnessDevice } from '../lib/harness-devices.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { runnerDetailsStatus, type RunnerDetails } from '../lib/runner-details.ts'
import { formatEpoch, runnerEngineState, runnerWorkspacePaths } from '../lib/runners.ts'
import type { RunnerDetailsState } from '../lib/use-runner-details.ts'
import { ListSkeleton } from './list-skeleton.tsx'
import { RefreshButton, Section, Updated } from './runner-details-parts.tsx'
import { RunnerLogs } from './runner-logs.tsx'
import { RunnerWorkspaces } from './runner-workspaces.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { List, ListItem, Text } from '@clara/ui/components/typography'

const ENGINE_ROUTES: Record<NonNullable<ClaraRunnerEngine['route']>, string> = {
  override: 'set by environment',
  direct: 'direct',
  proxy: 'through the hub',
  default: 'default address',
}

type RunnerDialogProps = {
  device: HarnessDevice
  /** The card's small status; all an older adapter can report. */
  status?: ClaraHarnessRunnerStatus
  report: RunnerDetailsState
  now: number
  onRefresh: () => void
  onStopWorkspace: (path: string) => void
}

/** Everything about one device's runner, for the hub and adapters alike. */
export function RunnerDialog({
  open,
  onClose,
  ...props
}: RunnerDialogProps & { open: boolean; onClose: () => void }) {
  const { device, report, now, onRefresh } = props
  const { value, loadedAt, loading } = report.details
  const view = deviceRunnerView(device, value ? runnerDetailsStatus(value) : props.status)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-start gap-3 pr-8">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control border border-border bg-muted/30">
              <HardDrivesIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="break-all">Runner on {device.hostname}</DialogTitle>
                <StatusBadge tone={view.tone}>{view.label}</StatusBadge>
                {device.hub ? <StatusBadge tone="info">Hub</StatusBadge> : null}
              </div>
              <DialogDescription>
                Runs scripts for {device.hub ? 'the hub and ' : ''}every adapter on this device.
              </DialogDescription>
            </div>
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="flex shrink-0 items-center gap-1"
            >
              {loadedAt !== undefined ? <Updated at={loadedAt} now={now} /> : null}
              <RefreshButton
                label="Refresh the runner details"
                loading={loading}
                disabled={!report.available}
                onClick={onRefresh}
              />
            </Text>
          </div>
        </DialogHeader>
        <div className="-mr-2 min-h-0 overflow-y-auto pr-2">
          <RunnerDetailsBody {...props} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The modal content, apart from the dialog portal so it can render in tests. */
export function RunnerDetailsBody({
  device,
  status,
  report,
  now,
  onStopWorkspace,
}: Omit<RunnerDialogProps, 'onRefresh'>) {
  const { redact } = usePeek()
  const { value, error, loading } = report.details
  const unsupported =
    status?.state === 'unsupported' ||
    (error instanceof ClaraApiError && error.code === 'runner_unsupported')

  return (
    <div className="space-y-3">
      {report.stopError ? <Notice tone="danger">{redact(report.stopError)}</Notice> : null}
      {unsupported ? (
        <Notice tone="info">
          Update the adapters on this device to see full runner details, logs, and workspace
          controls.
        </Notice>
      ) : error !== undefined ? (
        <Notice tone="danger">
          {redact(error instanceof Error ? error.message : String(error))}
        </Notice>
      ) : null}

      {value ? (
        <>
          <RunnerSummary details={value} now={now} />
          <RunnerWorkspaces
            device={device}
            details={value}
            stopping={report.stopping}
            onStop={onStopWorkspace}
          />
          <RunnerConsumers consumers={value.device.consumers} now={now} />
          <RunnerRegistrations runners={value.runners} />
          <RunnerLogs
            logs={report.logs}
            path={value.device.log}
            now={now}
            onLoad={report.loadLogs}
          />
        </>
      ) : !report.available ? (
        <EmptyState>No adapter on this device is online, so its runner cannot be read.</EmptyState>
      ) : loading ? (
        <ListSkeleton label="Loading runner details" rows={4} rowClassName="h-20" />
      ) : status && unsupported ? (
        <BasicStatus status={status} now={now} />
      ) : null}
    </div>
  )
}

/** The fields every adapter with a runner route reports. */
function BasicStatus({ status, now }: { status: ClaraHarnessRunnerStatus; now: number }) {
  const { redact } = usePeek()
  return (
    <div className="min-w-0">
      <KeyValue label="Process">
        {status.pid !== undefined
          ? `pid ${status.pid}${
              status.startedAt !== undefined
                ? ` · started ${formatEpoch(status.startedAt, now)}`
                : ''
            }`
          : 'Not running'}
      </KeyValue>
      <KeyValue label="Lock owner">{status.owner ?? 'None'}</KeyValue>
      <KeyValue label="Consumers">{status.consumers ?? 'Unknown'}</KeyValue>
      <KeyValue label="Workspaces" mono>
        {status.workspaces.length > 0 ? redact(status.workspaces.join(', ')) : 'None'}
      </KeyValue>
    </div>
  )
}

function RunnerSummary({ details, now }: { details: RunnerDetails; now: number }) {
  const { redact } = usePeek()
  const { engine, device, hub, managers } = details
  const engineState = runnerEngineState(engine)
  const { managed, lock } = device
  const processes = managers
    ? [
        managers.supervisorPid !== null ? `supervisor pid ${managers.supervisorPid}` : undefined,
        managers.managerPid !== null ? `detached pid ${managers.managerPid}` : undefined,
      ].filter((entry): entry is string => entry !== undefined)
    : []

  return (
    <div className="min-w-0">
      <KeyValue label="Process">
        {managed
          ? `pid ${managed.pid} · started ${formatEpoch(managed.startedAt, now)}`
          : 'Not running'}
      </KeyValue>
      <KeyValue label="Engine URL">
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <StatusBadge tone={engineState.tone}>{engineState.label}</StatusBadge>
          <Text as="span" variant="caption" font="mono" className="break-all">
            {redact(engine.url)}
          </Text>
          {engine.route ? (
            <Text as="span" variant="caption" tone="muted">
              {ENGINE_ROUTES[engine.route]}
            </Text>
          ) : null}
        </span>
      </KeyValue>
      {!engine.reachable && engine.error ? (
        <div className="border-b border-border py-1.5">
          <Notice tone="warning">{redact(engine.error)}</Notice>
        </div>
      ) : null}
      {hub ? (
        <>
          <KeyValue label="Hub control">
            <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
              <StatusBadge tone={hub.enabled ? 'success' : 'neutral'}>
                {hub.enabled ? 'Enabled' : 'Disabled'}
              </StatusBadge>
              <Text as="span" variant="caption" font="mono" className="break-all">
                {redact(hub.base)}
              </Text>
            </span>
          </KeyValue>
          <KeyValue label="Hub wanted" mono>
            {hub.wanted.length > 0 ? redact(runnerWorkspacePaths(hub.wanted).join(', ')) : 'None'}
          </KeyValue>
        </>
      ) : null}
      {managers ? (
        <KeyValue label="Managers">
          {processes.length > 0 ? processes.join(' · ') : 'None'}
        </KeyValue>
      ) : null}
      <KeyValue label="Device lock">
        {lock
          ? `${lock.adapter || lock.owner} pid ${lock.pid}${
              lock.childPid !== undefined ? ` · child pid ${lock.childPid}` : ''
            } · heartbeat ${formatEpoch(lock.heartbeatAt, now)}`
          : 'Unlocked'}
      </KeyValue>
      <KeyValue label="Log" mono>
        {redact(device.log)}
      </KeyValue>
    </div>
  )
}

function RunnerConsumers({ consumers, now }: { consumers: ClaraRunnerConsumer[]; now: number }) {
  const { redact } = usePeek()
  return (
    <Section title="Consumers">
      {consumers.length === 0 ? (
        <Text variant="caption" tone="muted">
          No live consumers are registered.
        </Text>
      ) : (
        <List plain className="divide-y divide-border" aria-label="Runner consumers">
          {consumers.map((consumer) => (
            <ListItem key={consumer.id} className="py-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge tone={consumer.kind === 'hub' ? 'info' : 'neutral'}>
                  {consumer.kind}
                  {consumer.name ? ` · ${consumer.name}` : ''}
                </StatusBadge>
                <Text as="span" variant="caption" tone="muted">
                  pid {consumer.pid} · updated {formatEpoch(consumer.updatedAt, now)}
                </Text>
              </div>
              {consumer.workspaces.length > 0 ? (
                <Text
                  as="div"
                  variant="caption"
                  font="mono"
                  tone="muted"
                  className="mt-0.5 break-all"
                >
                  {redact(runnerWorkspacePaths(consumer.workspaces).join(', '))}
                </Text>
              ) : null}
            </ListItem>
          ))}
        </List>
      )}
    </Section>
  )
}

function RunnerRegistrations({ runners }: { runners: ClaraRunnerSnapshot[] }) {
  const { redact } = usePeek()
  if (runners.length === 0) return null
  return (
    <Section title="Engine registrations">
      <List plain className="divide-y divide-border" aria-label="Runner registrations">
        {runners.map((runner) => (
          <ListItem key={runner.id} className="flex flex-wrap items-center gap-1.5 py-1.5">
            <StatusBadge tone={runner.live ? 'success' : 'warning'}>
              {runner.live ? 'live' : 'stale'}
            </StatusBadge>
            <Text as="span" variant="caption" font="mono" className="break-all">
              {redact(runner.workspace)}
            </Text>
            <Text as="span" variant="caption" tone="muted">
              {[
                runner.platform,
                runner.version ? `v${runner.version}` : '',
                `age ${formatDuration(runner.ageMs)}`,
                runner.uptimeMs !== null ? `uptime ${formatDuration(runner.uptimeMs)}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </ListItem>
        ))}
      </List>
    </Section>
  )
}
