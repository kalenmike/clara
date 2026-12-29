import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Card } from '@clara/ui/components/card'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Notice } from '@clara/ui/patterns/notice'
import { Button } from '@clara/ui/components/button'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Label } from '@clara/ui/components/label'
import { Heading, InlineCode, Strong, Text } from '@clara/ui/components/typography'
import { callTool, cancelAllRuns, getRun, getRuns, getRunSnapshot, getStep } from '../api'
import type { LabStream } from '../useLab'
import type {
  CompiledNode,
  PackageEntryInfo,
  RunRow,
  RunSnapshot,
  StatusResult,
  StepDetail,
  StepSummary,
} from '../types'
import { dateTime, formatTokens, short, statusTone } from '../lib/format'
import { friendlyError } from '../lib/errors'
import {
  debugRuns as onlyDebugRuns,
  isActiveRun,
  isDebugRun,
  sortRuns,
  visibleRuns,
} from '../lib/runs'
import { currentStepPath, statusCounts } from '../lib/run-graph'
import { findCompiledNode } from '../lib/tree'
import { Icon } from './Icon'
import { totalUsage } from '../lib/usage'
import { DetailPanel } from './DetailPanel'
import { PipelineGraph } from './PipelineGraph'
import { RunEvents, RunStepDetail } from './RunDetail'
import { RunTree } from './StepTree'

const NO_PACKAGES: PackageEntryInfo[] = []

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function originText(run: RunRow): string {
  const harness = run.origin_harness ?? 'no harness'
  const agent = run.origin_agent ? ` / ${run.origin_agent}` : ''
  return `${harness}${agent} · ${run.origin_kind}`
}

export function Runs({
  stream,
  hostWorkspace,
  active,
  showDebugRuns,
  onShowDebugRunsChange,
  focusRunID,
  onFocusHandled,
  onOpenReview,
  onNotice,
}: {
  stream: LabStream
  hostWorkspace: string
  active: boolean
  showDebugRuns: boolean
  onShowDebugRunsChange: (value: boolean) => void
  focusRunID?: number
  onFocusHandled: () => void
  onOpenReview: (runID: number) => void
  onNotice: (message: string) => void
}) {
  const [runs, setRuns] = useState<RunRow[]>([])
  const [selectedID, setSelectedID] = useState<number | undefined>()
  const [status, setStatus] = useState<StatusResult | null>(null)
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null)
  const [snapshotError, setSnapshotError] = useState<string | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | undefined>()
  const [stepDetail, setStepDetail] = useState<StepDetail | null>(null)
  const [stepLoading, setStepLoading] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<
    { kind: 'cancel'; runID: number } | { kind: 'killAll' } | null
  >(null)
  const snapshotCache = useRef(new Map<number, RunSnapshot>())

  const refreshRuns = useCallback(async () => {
    try {
      const result = await getRuns()
      const list = Array.isArray(result.value) ? (result.value as RunRow[]) : []
      setRuns(list)
    } catch (cause) {
      setError(message(cause))
    }
  }, [])

  const refreshStatus = useCallback(async (id: number) => {
    try {
      const result = await getRun(id)
      if (!result.value || typeof result.value !== 'object') return
      const value = result.value as StatusResult
      setStatus(value)
      setSelectedPath((current) =>
        current && value.steps.some((step) => step.path === current)
          ? current
          : currentStepPath(value.steps)
      )
    } catch (cause) {
      setError(message(cause))
    }
  }, [])

  useEffect(() => {
    if (!active) return
    void refreshRuns()
  }, [active, refreshRuns])

  useEffect(() => {
    const visible = sortRuns(visibleRuns(runs, showDebugRuns))
    setSelectedID((current) =>
      current && visible.some((run) => run.id === current) ? current : visible[0]?.id
    )
  }, [runs, showDebugRuns])

  useEffect(() => {
    setError(null)
    setSelectedPath(undefined)
    setStepDetail(null)
    setStepLoading(false)
    setDetailOpen(false)
  }, [selectedID])

  useEffect(() => {
    if (!active) return
    if (!selectedID) {
      setStatus(null)
      return
    }
    void refreshStatus(selectedID)
  }, [active, selectedID, refreshStatus])

  useEffect(() => {
    if (!active || !selectedID) {
      setSnapshot(null)
      setSnapshotError(null)
      return
    }
    const cached = snapshotCache.current.get(selectedID)
    if (cached) {
      setSnapshot(cached)
      setSnapshotError(null)
      return
    }
    let cancelled = false
    setSnapshot(null)
    setSnapshotError(null)
    getRunSnapshot(selectedID)
      .then((value) => {
        if (cancelled) return
        snapshotCache.current.set(selectedID, value)
        setSnapshot(value)
      })
      .catch((cause) => {
        if (!cancelled) setSnapshotError(message(cause))
      })
    return () => {
      cancelled = true
    }
  }, [active, selectedID])

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => {
      void refreshRuns()
      if (selectedID) void refreshStatus(selectedID)
    }, 400)
    return () => window.clearTimeout(timer)
  }, [active, stream.eventRevision, selectedID, refreshRuns, refreshStatus])

  useEffect(() => {
    if (!active || !selectedID || !selectedPath) {
      setStepDetail(null)
      setStepLoading(false)
      return
    }
    if (
      !status ||
      status.run.id !== selectedID ||
      !status.steps.some((entry) => entry.path === selectedPath)
    ) {
      setStepDetail(null)
      setStepLoading(false)
      return
    }
    let cancelled = false
    setStepLoading(true)
    getStep(selectedID, selectedPath)
      .then((value) => {
        if (!cancelled) setStepDetail(value)
      })
      .catch((cause) => {
        if (!cancelled) {
          setStepDetail(null)
          setError(message(cause))
        }
      })
      .finally(() => {
        if (!cancelled) setStepLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [active, selectedID, selectedPath, status])

  useEffect(() => {
    if (!focusRunID || !runs.length) return
    const run = runs.find((entry) => entry.id === focusRunID)
    if (!run) {
      onFocusHandled()
      return
    }
    if (isDebugRun(run) && !showDebugRuns) {
      onShowDebugRunsChange(true)
      return
    }
    setSelectedID(run.id)
    onFocusHandled()
  }, [focusRunID, runs, showDebugRuns, onFocusHandled, onShowDebugRunsChange])

  const debug = onlyDebugRuns(runs)
  const visible = sortRuns(visibleRuns(runs, showDebugRuns))
  const allActiveCount = runs.filter(isActiveRun).length
  const hiddenDebugActive = debug.filter(isActiveRun).length
  const selectedStatus = status && status.run.id === selectedID ? status : null
  const selectedRun = selectedStatus?.run ?? visible.find((run) => run.id === selectedID)
  const totals = totalUsage(selectedStatus?.steps ?? [])
  const activeSnapshot = snapshot && snapshot.run_id === selectedID ? snapshot : null
  const selectedNode: CompiledNode | undefined =
    activeSnapshot && selectedPath ? findCompiledNode(activeSnapshot.root, selectedPath) : undefined
  const activeStep = stepDetail && stepDetail.path === selectedPath ? stepDetail : null
  const statusByPath = useMemo(
    () => new Map((selectedStatus?.steps ?? []).map((step) => [step.path, step.status] as const)),
    [selectedStatus]
  )
  const executedPaths = useMemo(
    () => new Set((selectedStatus?.steps ?? []).map((step) => step.path)),
    [selectedStatus]
  )
  const summary = useMemo(() => statusCounts(selectedStatus?.steps ?? []), [selectedStatus])
  const isDebug = selectedRun ? isDebugRun(selectedRun) : false
  const friendly = error ? friendlyError(error, 'runtime') : null

  const tick = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await callTool('clara_tick', {})
      if (selectedID) await refreshStatus(selectedID)
      await refreshRuns()
      onNotice('Watchdog tick complete.')
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (runID: number): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await callTool('clara_cancel', {
        run_id: runID,
        reason: 'cancelled from Clara Lab runs',
      })
      await refreshStatus(runID)
      await refreshRuns()
      onNotice(`Run #${runID} cancelled.`)
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  const killAll = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await cancelAllRuns()
      await refreshRuns()
      if (selectedID) await refreshStatus(selectedID)
      if (result.failed.length) {
        setError(
          `Cancelled ${result.cancelled} runs, but ${result.failed.length} failed: ${result.failed
            .map((entry) => `#${entry.id} ${entry.error}`)
            .join('; ')}`
        )
      } else {
        onNotice(
          result.cancelled
            ? `Cancelled ${result.cancelled} active run${result.cancelled === 1 ? '' : 's'}.`
            : 'No active runs to cancel.'
        )
      }
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  const hiddenDebugCount = showDebugRuns ? 0 : hiddenDebugActive
  const killAllScope = hiddenDebugCount
    ? ` This includes ${hiddenDebugCount} hidden debug run${hiddenDebugCount === 1 ? '' : 's'}.`
    : ''

  return (
    <div className="view runs-view flex h-full min-h-0 max-w-none flex-col overflow-hidden">
      <header className="view-head shrink-0">
        <div>
          <Text as="div" variant="inherit" weight="semibold" overline className="view-kicker">
            Operations
          </Text>
          <Heading level={1}>Runs</Heading>
          <Text as="p" variant="inherit" tone="muted">
            Inspect runs and stop runaway work. Debug runs are hidden by default; start and step
            them from the Debug dock on Review.
          </Text>
        </div>
        <div className="view-head-actions">
          {allActiveCount ? <StatusBadge tone="info">{allActiveCount} active</StatusBadge> : null}
          {!showDebugRuns && hiddenDebugActive ? (
            <StatusBadge tone="warning">{hiddenDebugActive} debug hidden</StatusBadge>
          ) : null}
          <Label className="check runs-debug-toggle font-normal leading-normal">
            <Checkbox
              checked={showDebugRuns}
              onCheckedChange={(value) => onShowDebugRunsChange(value === true)}
            />
            Show debug runs{debug.length ? ` (${debug.length})` : ''}
          </Label>
          <Button
            type="button"
            onClick={() => void refreshRuns()}
            disabled={busy}
            variant="outline"
          >
            Refresh
          </Button>
          <Button
            type="button"
            onClick={() => setConfirm({ kind: 'killAll' })}
            disabled={busy || !allActiveCount}
            variant="destructive"
          >
            Kill all runs
          </Button>
        </div>
      </header>

      {friendly ? (
        <Notice tone="danger" title={`${friendly.title}.`} className="mb-2 shrink-0">
          {friendly.detail}
          {friendly.hint ? (
            <Text as="div" variant="caption" className="mt-1">
              {friendly.hint}
            </Text>
          ) : null}
        </Notice>
      ) : null}

      <div className="runs-grid min-h-0 flex-1">
        <Card asChild>
          <aside className="run-list">
            <div className="mb-2 flex items-start justify-between gap-2.5">
              <Heading level={3}>Runs</Heading>
              <Text as="span" variant="inherit" tone="muted">
                {visible.length}
              </Text>
            </div>
            <div className="run-list-items">
              {visible.map((run) => (
                <Button
                  key={run.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`run-item ${selectedID === run.id ? 'selected' : ''}`}
                  onClick={() => setSelectedID(run.id)}
                >
                  <div className="row-between">
                    <Text as="span" variant="inherit">
                      <Strong>#{run.id}</Strong> {run.target}
                    </Text>
                    <span className="row">
                      {isDebugRun(run) ? <StatusBadge tone="warning">debug</StatusBadge> : null}
                      <StatusBadge tone={statusTone(run.state)}>{run.state}</StatusBadge>
                    </span>
                  </div>
                  <Text as="div" variant="inherit" tone="muted">
                    {short(run.prompt, 90)}
                  </Text>
                  <Text as="div" variant="inherit" tone="muted" className="run-origin">
                    {originText(run)}
                  </Text>
                </Button>
              ))}
              {!visible.length ? (
                <EmptyState>
                  {debug.length && !showDebugRuns ? (
                    <>
                      No external runs.{' '}
                      <Button
                        type="button"
                        variant="link"
                        className="inline h-auto p-0"
                        onClick={() => onShowDebugRunsChange(true)}
                      >
                        Show {debug.length} debug run{debug.length === 1 ? '' : 's'}
                      </Button>
                    </>
                  ) : (
                    'No runs yet.'
                  )}
                </EmptyState>
              ) : null}
            </div>

            {selectedStatus?.alerts.length ? (
              <>
                <div className="mb-2 flex items-start justify-between gap-2.5">
                  <Heading level={3}>Alerts</Heading>
                </div>
                <div className="alert-list">
                  {selectedStatus.alerts.map((alert) => (
                    <Text key={alert.id} as="div" variant="inherit" className="alert">
                      <div className="row-between">
                        <StatusBadge tone="warning">{alert.kind}</StatusBadge>
                        <InlineCode>#{alert.id}</InlineCode>
                      </div>
                      <Text as="div" variant="inherit">
                        {alert.title}
                      </Text>
                      <Text as="div" variant="inherit" tone="muted">
                        {alert.body}
                      </Text>
                    </Text>
                  ))}
                </div>
              </>
            ) : null}
          </aside>
        </Card>

        <Card asChild>
          <section className="run-main">
            {selectedStatus && selectedRun ? (
              <>
                <div className="run-main-body min-h-0 flex-1 overflow-auto">
                  <div className="run-head">
                    <div>
                      <div className="work-title">
                        <StatusBadge tone={statusTone(selectedRun.state)}>
                          {selectedRun.state}
                        </StatusBadge>
                        {isDebug ? <StatusBadge tone="warning">debug</StatusBadge> : null}
                        <Heading level={2}>Run #{selectedRun.id}</Heading>
                        <Text as="span" variant="inherit" tone="muted">
                          {selectedRun.target}
                        </Text>
                      </div>
                      <Text as="div" variant="inherit" tone="muted">
                        {short(selectedRun.prompt, 180)}
                      </Text>
                    </div>
                    <div className="run-head-actions">
                      <div className="chips">
                        {selectedStatus.stepCount ? (
                          <Text as="span" variant="inherit" className="chip">
                            {doneStepCount(selectedStatus.steps)}/{selectedStatus.stepCount} steps
                          </Text>
                        ) : null}
                        {summary.running ? (
                          <StatusBadge tone="info">{summary.running} running</StatusBadge>
                        ) : null}
                        {summary.failed ? (
                          <StatusBadge tone="danger">{summary.failed} failed</StatusBadge>
                        ) : null}
                        {summary.done ? (
                          <StatusBadge tone="success">{summary.done} done</StatusBadge>
                        ) : null}
                        <Text as="span" variant="inherit" className="chip">
                          {selectedRun.pipeline_ref}
                        </Text>
                        {selectedRun.enforcement === 'strict' ? (
                          <Text as="span" variant="inherit" className="chip chip-warn">
                            strict
                          </Text>
                        ) : null}
                      </div>
                      {isDebug ? (
                        <Button
                          type="button"
                          onClick={() => onOpenReview(selectedRun.id)}
                          variant="ghost"
                          size="xs"
                        >
                          Continue on Review
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        onClick={() => setConfirm({ kind: 'cancel', runID: selectedRun.id })}
                        disabled={busy || !isActiveRun(selectedRun)}
                        variant="destructive"
                      >
                        <Icon name="stop" size={14} />
                        Cancel run
                      </Button>
                    </div>
                  </div>

                  <div className="grid three">
                    <KeyValue label="Host files">{hostWorkspace || '—'}</KeyValue>
                    <KeyValue label="Engine workspace">{selectedRun.workspace}</KeyValue>
                    {selectedRun.origin_workspace ? (
                      <KeyValue label="Worker workspace">{selectedRun.origin_workspace}</KeyValue>
                    ) : null}
                    {selectedRun.origin_machine ? (
                      <KeyValue label="Origin machine">{selectedRun.origin_machine}</KeyValue>
                    ) : null}
                    <KeyValue label="Origin">{originText(selectedRun)}</KeyValue>
                    <KeyValue label="Created">{dateTime(selectedRun.created_at)}</KeyValue>
                    <KeyValue label="Finished">
                      {selectedRun.finished_at ? dateTime(selectedRun.finished_at) : '—'}
                    </KeyValue>
                    <KeyValue label="Hash">{selectedRun.hash.slice(0, 20)}</KeyValue>
                    <KeyValue label="Tokens">{formatTokens(totals.tokens)}</KeyValue>
                    <KeyValue label="Calls">{totals.calls}</KeyValue>
                  </div>
                  {selectedRun.error ? <Notice tone="danger">{selectedRun.error}</Notice> : null}

                  {snapshotError ? (
                    <>
                      <Notice tone="warning" title="Pinned pipeline unavailable.">
                        {snapshotError} Showing the recorded step list instead.
                      </Notice>
                      <div className="mb-2 flex items-start justify-between gap-2.5">
                        <Heading level={3}>Steps</Heading>
                        <Text as="span" variant="inherit" tone="muted">
                          click a step for its result, lease, and usage
                        </Text>
                      </div>
                      <RunTree
                        steps={selectedStatus.steps}
                        selected={selectedPath}
                        onSelect={(entry: StepSummary) => setSelectedPath(entry.path)}
                      />
                      <RunStepDetail step={activeStep ?? undefined} />
                    </>
                  ) : (
                    <>
                      <div className="rounded-popover border bg-card">
                        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                          <Heading level={3}>Pipeline graph</Heading>
                          <Text as="span" variant="inherit" tone="muted">
                            read-only
                          </Text>
                          <div className="ml-auto flex flex-wrap items-center gap-1.5">
                            {summary.running ? (
                              <StatusBadge tone="info">{summary.running} running</StatusBadge>
                            ) : null}
                            {summary.failed ? (
                              <StatusBadge tone="danger">{summary.failed} failed</StatusBadge>
                            ) : null}
                            {summary.done ? (
                              <StatusBadge tone="success">{summary.done} done</StatusBadge>
                            ) : null}
                          </div>
                        </div>
                        <div className="run-graph">
                          {activeSnapshot ? (
                            <PipelineGraph
                              root={activeSnapshot.root}
                              packages={NO_PACKAGES}
                              selected={selectedNode}
                              onSelect={(node) => {
                                setSelectedPath(node.path)
                                setDetailOpen(true)
                              }}
                              rootBadge={`#${activeSnapshot.run_id}`}
                              statusByPath={statusByPath}
                              executedPaths={executedPaths}
                            />
                          ) : (
                            <Text
                              as="div"
                              variant="body"
                              tone="muted"
                              className="grid h-full place-items-center p-6"
                            >
                              Loading pinned pipeline…
                            </Text>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {selectedStatus.children.length ? (
                    <>
                      <div className="mb-2 flex items-start justify-between gap-2.5">
                        <Heading level={3}>Child runs</Heading>
                      </div>
                      <div className="children">
                        {selectedStatus.children.map((child) => (
                          <Button
                            key={child.id}
                            type="button"
                            onClick={() => setSelectedID(child.id)}
                            variant="ghost"
                            size="xs"
                          >
                            #{child.id} {child.target} · {child.state}
                          </Button>
                        ))}
                      </div>
                    </>
                  ) : null}

                  <SectionCard
                    title={
                      <>
                        Events{' '}
                        <Text as="span" variant="caption" tone="muted">
                          ({stream.events.filter((event) => event.run_id === selectedID).length})
                        </Text>
                      </>
                    }
                    collapsible
                  >
                    <RunEvents
                      events={stream.events.filter((event) => event.run_id === selectedID)}
                    />
                  </SectionCard>

                  <SectionCard title="Recovery controls" collapsible>
                    <div className="actions">
                      <Button
                        type="button"
                        onClick={() => void tick()}
                        disabled={busy}
                        variant="outline"
                      >
                        Watchdog tick
                      </Button>
                    </div>
                    <Text as="div" variant="inherit" tone="muted">
                      Repairs stalled steps and expired leases. Heartbeat and lease controls live in
                      the Debug dock on Review.
                    </Text>
                  </SectionCard>
                </div>
              </>
            ) : (
              <div className="run-empty">
                <Icon name="runs" size={28} />
                <Heading level={2}>
                  {visible.length
                    ? 'Select a run'
                    : debug.length && !showDebugRuns
                      ? 'Debug runs are hidden'
                      : 'No runs yet'}
                </Heading>
                <Text as="p" variant="inherit" tone="muted">
                  {visible.length
                    ? 'Choose a run from the list to inspect its steps, work orders, and events.'
                    : debug.length && !showDebugRuns
                      ? 'This page shows owned runs by default. Show debug runs to inspect lab tests.'
                      : 'Start a debug run from the Debug dock on Review.'}
                </Text>
                {debug.length && !showDebugRuns ? (
                  <Button
                    type="button"
                    onClick={() => onShowDebugRunsChange(true)}
                    variant="outline"
                  >
                    Show debug runs ({debug.length})
                  </Button>
                ) : null}
              </div>
            )}
          </section>
        </Card>
      </div>

      {activeSnapshot ? (
        <DetailPanel
          node={selectedNode}
          root={activeSnapshot.root}
          step={activeStep ?? undefined}
          stepLoading={stepLoading && !activeStep}
          collapsed={!detailOpen}
          onToggle={() => setDetailOpen((value) => !value)}
          onSelectNode={(node) => {
            setSelectedPath(node.path)
            setDetailOpen(true)
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        title={
          confirm?.kind === 'killAll'
            ? 'Cancel all runs'
            : confirm
              ? `Cancel run #${confirm.runID}`
              : 'Cancel run'
        }
        description={
          confirm?.kind === 'killAll'
            ? `Cancel every active run and its children?${killAllScope} This cannot be undone.`
            : confirm
              ? `Cancel run #${confirm.runID} and all of its children?`
              : ''
        }
        confirmLabel={confirm?.kind === 'killAll' ? 'Kill all runs' : 'Cancel run'}
        pendingLabel="Cancelling…"
        pending={busy}
        danger
        onOpenChange={(next) => {
          if (!next) setConfirm(null)
        }}
        onConfirm={() => {
          if (!confirm || busy) return
          if (confirm.kind === 'killAll') void killAll()
          else void cancel(confirm.runID)
        }}
      />
    </div>
  )
}

function doneStepCount(steps: StepSummary[]): number {
  return steps.filter(
    (step) =>
      (step.type === 'agent' || step.type === 'router' || step.type === 'script') &&
      (step.status === 'done' || step.status === 'skipped')
  ).length
}
