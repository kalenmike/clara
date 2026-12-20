import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  HardDrivesIcon,
  PlayIcon,
  StopIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import type {
  ClaraRunnerConsumer,
  ClaraRunnerLogsResponse,
  ClaraRunnerReport,
} from '@clara/api-contract'
import { formatDuration, formatRelative, formatTimestamp } from '../lib/format.ts'
import { usePeek } from '../lib/peek-context.tsx'
import {
  epochTime,
  fetchRunnerLogs,
  runnerEngineState,
  runnerHubState,
  runnerWorkspacePaths,
  uniqueWorkspacePaths,
} from '../lib/runners.ts'
import { useHubRunner } from '../lib/use-hub-runner.ts'
import { Badge, CardBody, EmptyState, KeyValue, Notice, PanelCard } from './primitives.tsx'

const LOG_TAIL = 200

export function HubRunnerCard({
  active,
  now,
  onChanged,
}: {
  active: boolean
  now: number
  onChanged: () => void
}) {
  const { redact } = usePeek()
  const runner = useHubRunner({ active })
  const [logsOpen, setLogsOpen] = useState(false)
  const [workspace, setWorkspace] = useState('')
  const report = runner.report

  const run = async (action: 'start' | 'stop' | 'restart', path?: string) => {
    if (await runner.action(action, path)) onChanged()
  }

  const engine = report ? runnerEngineState(report) : undefined
  const hubState = report ? runnerHubState(report) : undefined

  return (
    <PanelCard
      title="Hub runner"
      description="Device script runner shared by the hub and adapters on this machine"
      icon={<HardDrivesIcon className="size-4" aria-hidden="true" />}
      action={
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {engine ? <Badge tone={engine.tone}>Engine {engine.label}</Badge> : null}
          {hubState ? <Badge tone={hubState.tone}>Hub {hubState.label}</Badge> : null}
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={runner.reload}
            disabled={runner.loading}
            aria-busy={runner.loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3 ${runner.loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </span>
      }
      notice={
        runner.error ? (
          <div className="px-4 pt-3">
            <Notice tone="danger">{redact(runner.error)}</Notice>
          </div>
        ) : null
      }
    >
      <CardBody>
        {!report ? (
          <EmptyState>
            {runner.loading ? 'Reading hub runner status…' : 'Hub runner status is not loaded yet.'}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void run('start')}
                disabled={runner.pending !== undefined}
              >
                {runner.pending === 'start' ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <PlayIcon className="size-3" aria-hidden="true" />
                )}
                Start
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void run('stop')}
                disabled={runner.pending !== undefined}
              >
                {runner.pending === 'stop' ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <StopIcon className="size-3" aria-hidden="true" />
                )}
                Stop
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void run('restart')}
                disabled={runner.pending !== undefined}
              >
                {runner.pending === 'restart' ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
                )}
                Restart
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="ml-auto"
                onClick={() => setLogsOpen((open) => !open)}
                aria-expanded={logsOpen}
              >
                {logsOpen ? 'Hide logs' : 'Logs'}
              </Button>
            </div>

            <RunnerSummary report={report} now={now} />

            <RunnerConsumers consumers={report.device.consumers} now={now} />

            <RunnerRegistrations report={report} />

            <div className="rounded-md border border-border bg-muted/20 p-2.5">
              <h3 className="text-[11px] font-semibold text-foreground">Workspaces</h3>
              <RunnerWorkspaceList
                report={report}
                pending={runner.pending}
                onStop={(path) => void run('stop', path)}
              />
              <form
                className="mt-2 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  const path = workspace.trim()
                  if (!path) return
                  void run('stop', path)
                  setWorkspace('')
                }}
              >
                <label className="min-w-48 flex-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Workspace path to stop
                  <Input
                    value={workspace}
                    onChange={(event) => setWorkspace(event.target.value)}
                    placeholder="/path/to/workspace"
                    aria-label="Workspace path to stop"
                    className="mt-1 h-7 text-xs"
                  />
                </label>
                <Button
                  type="submit"
                  variant="outline"
                  size="xs"
                  disabled={workspace.trim().length === 0 || runner.pending !== undefined}
                >
                  Stop workspace
                </Button>
              </form>
            </div>

            {logsOpen ? <RunnerLogs logPath={report.device.log} /> : null}
          </div>
        )}
      </CardBody>
    </PanelCard>
  )
}

function RunnerSummary({ report, now }: { report: ClaraRunnerReport; now: number }) {
  const { redact } = usePeek()
  const engine = runnerEngineState(report)
  const managers = [
    report.managers.supervisorPid !== null
      ? `supervisor pid ${report.managers.supervisorPid}`
      : undefined,
    report.managers.managerPid !== null ? `detached pid ${report.managers.managerPid}` : undefined,
  ].filter((value): value is string => value !== undefined)
  const managed = report.device.managed
  const lock = report.device.lock

  return (
    <div className="min-w-0">
      <KeyValue label="Engine" title={redact(report.engine.url)}>
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <Badge tone={engine.tone}>{engine.label}</Badge>
          <span className="font-mono text-[10px]">{redact(report.engine.url)}</span>
        </span>
      </KeyValue>
      {!report.engine.reachable && report.engine.error ? (
        <div className="border-b border-border py-1.5">
          <Notice tone="warning">{redact(report.engine.error)}</Notice>
        </div>
      ) : null}
      <KeyValue label="Hub control">
        <span className="inline-flex items-center gap-1.5">
          <Badge tone={report.hub.enabled ? 'success' : 'neutral'}>
            {report.hub.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
          <span className="font-mono text-[10px]">{redact(report.hub.base)}</span>
        </span>
      </KeyValue>
      <KeyValue label="Hub wanted">{formatWorkspacePaths(report.hub.wanted)}</KeyValue>
      <KeyValue label="Managers">{managers.length > 0 ? managers.join(' · ') : 'None'}</KeyValue>
      <KeyValue label="Device runner">
        {managed
          ? `pid ${managed.pid} · started ${formatEpoch(managed.startedAt, now)}${
              managed.workspaces.length > 0 ? ` · ${managed.workspaces.join(', ')}` : ''
            }`
          : 'Not running'}
      </KeyValue>
      <KeyValue label="Device lock">
        {lock
          ? `${lock.owner} pid ${lock.pid} · ${lock.adapter}${
              lock.childPid !== undefined ? ` · child pid ${lock.childPid}` : ''
            } · heartbeat ${formatEpoch(lock.heartbeatAt, now)}`
          : 'Unlocked'}
      </KeyValue>
      <KeyValue label="Device desired">{formatWorkspacePaths(report.device.desired)}</KeyValue>
      <KeyValue label="Device disabled">
        {report.device.disabled.length > 0 ? report.device.disabled.join(', ') : 'None'}
      </KeyValue>
      <KeyValue label="Log" mono>
        {redact(report.device.log)}
      </KeyValue>
    </div>
  )
}

function RunnerConsumers({ consumers, now }: { consumers: ClaraRunnerConsumer[]; now: number }) {
  const { redact } = usePeek()
  if (consumers.length === 0) {
    return (
      <div className="rounded-md border border-border bg-muted/20 p-2.5">
        <h3 className="text-[11px] font-semibold text-foreground">Consumers</h3>
        <p className="mt-1 text-[11px] text-muted-foreground">No live consumers are registered.</p>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-border bg-muted/20 p-2.5">
      <h3 className="text-[11px] font-semibold text-foreground">Consumers</h3>
      <ul className="mt-1.5 divide-y divide-border" aria-label="Runner consumers">
        {consumers.map((consumer) => (
          <li key={consumer.id} className="py-1.5 first:pt-0 last:pb-0 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] text-foreground">{consumer.id}</span>
              <Badge tone={consumer.kind === 'hub' ? 'info' : 'neutral'}>
                {consumer.kind}
                {consumer.name ? ` · ${consumer.name}` : ''}
              </Badge>
              <span className="text-[10px] text-muted-foreground">pid {consumer.pid}</span>
              <span className="text-[10px] text-muted-foreground">{consumer.machine}</span>
              <span className="text-[10px] text-muted-foreground">
                updated {formatEpoch(consumer.updatedAt, now)}
              </span>
            </div>
            {consumer.workspaces.length > 0 ? (
              <div className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground">
                {redact(consumer.workspaces.map((workspace) => workspace.path).join(', '))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function RunnerRegistrations({ report }: { report: ClaraRunnerReport }) {
  if (report.runners.length === 0) return null
  return (
    <div className="rounded-md border border-border bg-muted/20 p-2.5">
      <h3 className="text-[11px] font-semibold text-foreground">Engine registrations</h3>
      <ul className="mt-1.5 space-y-1" aria-label="Runner registrations">
        {report.runners.map((runner) => (
          <li
            key={`${runner.runnerId}:${runner.workspace}`}
            className="flex flex-wrap gap-1.5 text-[10px]"
          >
            <Badge tone={runner.live ? 'success' : 'warning'}>
              {runner.live ? 'live' : 'stale'}
            </Badge>
            <span className="break-all font-mono text-foreground">{runner.workspace}</span>
            <span className="text-muted-foreground">
              {runner.machine} · {runner.platform} · v{runner.version} · age{' '}
              {formatDuration(runner.ageMs)}
              {runner.uptimeMs !== null ? ` · uptime ${formatDuration(runner.uptimeMs)}` : ''}
            </span>
            <span className="text-muted-foreground">{runner.runnerId}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function RunnerWorkspaceList({
  report,
  pending,
  onStop,
}: {
  report: ClaraRunnerReport
  pending?: string
  onStop: (path: string) => void
}) {
  const desired = uniqueWorkspacePaths(
    runnerWorkspacePaths(report.hub.wanted),
    runnerWorkspacePaths(report.device.desired)
  )
  const disabled = report.device.disabled

  if (desired.length === 0 && disabled.length === 0) {
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">
        No workspaces are desired or disabled.
      </p>
    )
  }

  return (
    <div className="mt-1.5 space-y-1.5">
      {desired.map((path) => {
        const stopping = pending === `stop:${path}`
        return (
          <div
            key={`desired:${path}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 bg-card px-2 py-1.5"
          >
            <span className="min-w-0 break-all font-mono text-[10px] text-foreground">{path}</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onStop(path)}
              disabled={pending !== undefined}
            >
              {stopping ? (
                <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
              ) : (
                <StopIcon className="size-3" aria-hidden="true" />
              )}
              Stop workspace
            </Button>
          </div>
        )
      })}
      {disabled.map((path) => (
        <div
          key={`disabled:${path}`}
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 bg-muted/30 px-2 py-1.5"
        >
          <span className="min-w-0 break-all font-mono text-[10px] text-muted-foreground">
            {path}
          </span>
          <Badge tone="neutral">Disabled</Badge>
        </div>
      ))}
    </div>
  )
}

function RunnerLogs({ logPath }: { logPath: string }) {
  const { redact } = usePeek()
  const [data, setData] = useState<ClaraRunnerLogsResponse>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const requestSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++requestSeq.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await fetchRunnerLogs(LOG_TAIL)
      if (seq !== requestSeq.current) return
      setData(next)
    } catch (cause) {
      if (seq !== requestSeq.current) return
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(
    () => () => {
      requestSeq.current += 1
    },
    []
  )

  const lines = data ? data.lines.slice(-LOG_TAIL) : []

  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-all font-mono text-[10px] text-muted-foreground">
          {redact(data?.path ?? logPath)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => void load()}
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? (
            <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
          )}
          Refresh logs
        </Button>
      </div>
      {error ? (
        <Notice tone="danger">{redact(error)}</Notice>
      ) : loading && !data ? (
        <p role="status" className="text-[11px] text-muted-foreground">
          Loading runner logs…
        </p>
      ) : lines.length === 0 ? (
        <EmptyState>No runner log lines yet.</EmptyState>
      ) : (
        <>
          {data?.truncated ? (
            <Notice tone="info">Older log lines were omitted by the hub.</Notice>
          ) : null}
          <ol
            className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border bg-card p-2 font-mono text-[10px] leading-relaxed"
            aria-label="Hub runner logs"
          >
            {lines.map((line, index) => (
              <li key={`${index}:${line}`} className="break-words whitespace-pre-wrap">
                {redact(line)}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}

function formatWorkspacePaths(workspaces: ClaraRunnerReport['hub']['wanted']): string {
  return workspaces.length > 0 ? workspaces.map((workspace) => workspace.path).join(', ') : 'None'
}

function formatEpoch(ms: number, now: number): string {
  const value = epochTime(ms)
  if (!value) return '—'
  const relative = formatRelative(value, now)
  return relative === '—' ? '—' : `${relative} (${formatTimestamp(value)})`
}
