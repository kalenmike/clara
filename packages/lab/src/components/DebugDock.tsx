import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Textarea } from '@clara/ui/components/textarea'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { Notice } from '@clara/ui/patterns/notice'
import { Button } from '@clara/ui/components/button'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Label } from '@clara/ui/components/label'
import { Heading, InlineCode, Strong, Text } from '@clara/ui/components/typography'
import { callTool, getRun, getRuns, registerAdapter, setHeartbeat } from '../api'
import type { LabStream } from '../useLab'
import type { PreflightResult, RunRow, StatusResult } from '../types'
import { friendlyError } from '../lib/errors'
import { dateTime, short, statusTone } from '../lib/format'
import {
  debugRuns as onlyDebugRuns,
  isActiveRun,
  isDebugRun,
  latestActiveRun,
  sortRuns,
} from '../lib/runs'
import { Icon } from './Icon'
import { WorkOrderCard } from './WorkOrderCard'

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function valueText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function needsAdapter(value: unknown): boolean {
  const text = valueText(value).toLowerCase()
  return text.includes('enforcement_unavailable') || text.includes('strict enforcement')
}

export function DebugDock({
  stream,
  runtimeWorkspace,
  target,
  pauseAfterStep,
  onPauseAfterStepChange,
  active,
  preflight,
  onPreflight,
  onOpenSettings,
  onNotice,
  onOpenRun,
  focusRunID,
  onFocusHandled,
  expandSignal,
  runnable = true,
}: {
  stream: LabStream
  runtimeWorkspace: string
  target: string
  pauseAfterStep: boolean
  onPauseAfterStepChange: (value: boolean) => void
  active: boolean
  preflight: PreflightResult | null
  onPreflight: () => void
  onOpenSettings: () => void
  onNotice: (message: string) => void
  onOpenRun: (runID: number) => void
  focusRunID?: number
  onFocusHandled: () => void
  expandSignal: number
  runnable?: boolean
}) {
  const [runs, setRuns] = useState<RunRow[]>([])
  const [selectedID, setSelectedID] = useState<number | undefined>()
  const [status, setStatus] = useState<StatusResult | null>(null)
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<number | undefined>()

  const promptRef = useRef<HTMLTextAreaElement>(null)
  const seenExpand = useRef(0)

  const refreshRuns = useCallback(async () => {
    try {
      const result = await getRuns()
      const list = Array.isArray(result.value) ? (result.value as RunRow[]) : []
      setRuns(list)
      setSelectedID((current) => {
        const debug = onlyDebugRuns(list)
        if (current && debug.some((run) => run.id === current)) return current
        return latestActiveRun(debug)?.id
      })
    } catch (cause) {
      setError(message(cause))
    }
  }, [])

  const refreshStatus = useCallback(async (id: number) => {
    try {
      const result = await getRun(id)
      if (!result.value || typeof result.value !== 'object') return
      setStatus(result.value as StatusResult)
    } catch (cause) {
      setError(message(cause))
    }
  }, [])

  useEffect(() => {
    if (!active) return
    void refreshRuns()
  }, [active, refreshRuns])

  useEffect(() => {
    if (!active) return
    if (!selectedID) {
      setStatus(null)
      return
    }
    void refreshStatus(selectedID)
  }, [active, selectedID, refreshStatus])

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => {
      void refreshRuns()
      if (selectedID) void refreshStatus(selectedID)
    }, 400)
    return () => window.clearTimeout(timer)
  }, [active, stream.eventRevision, selectedID, refreshRuns, refreshStatus])

  useEffect(() => {
    if (!expandSignal || expandSignal === seenExpand.current) return
    seenExpand.current = expandSignal
    setOpen(true)
    window.setTimeout(() => promptRef.current?.focus(), 0)
  }, [expandSignal])

  useEffect(() => {
    if (!focusRunID || !runs.length) return
    const run = runs.find((entry) => entry.id === focusRunID)
    if (!run || !isDebugRun(run)) {
      onFocusHandled()
      return
    }
    setSelectedID(run.id)
    setOpen(true)
    onFocusHandled()
  }, [focusRunID, runs, onFocusHandled])

  const debug = sortRuns(onlyDebugRuns(runs))
  const selectedStatus = status && status.run.id === selectedID ? status : null
  const selected = selectedStatus?.run ?? debug.find((run) => run.id === selectedID)
  const work = (stream.snapshot?.work ?? []).filter(
    (record) => !selectedID || record.order.run_id === selectedID
  )
  const heartbeat = stream.snapshot?.heartbeat ?? true
  const stepRows =
    selectedStatus?.steps.filter(
      (entry) => entry.type === 'agent' || entry.type === 'router' || entry.type === 'script'
    ) ?? []
  const doneSteps = stepRows.filter(
    (entry) => entry.status === 'done' || entry.status === 'skipped'
  ).length
  const totalSteps = selectedStatus?.stepCount
  const currentStep =
    selectedStatus?.steps.find((entry) => entry.status === 'running') ??
    selectedStatus?.steps.find((entry) => entry.status === 'waiting') ??
    selectedStatus?.steps.find(
      (entry) => entry.type === 'agent' || entry.type === 'router' || entry.type === 'script'
    )
  const currentActive = selected ? isActiveRun(selected) : false
  const friendly = error ? friendlyError(error, 'start') : null

  const start = async (): Promise<void> => {
    if (!runnable) {
      setError('Wrapper previews do not start runs. Select a pipeline target instead.')
      return
    }
    if (!prompt.trim()) {
      setError('Enter a prompt before starting a debug run.')
      return
    }
    if (!runtimeWorkspace.trim()) {
      setError('The engine has not reported its workspace yet. Reconnect in Settings.')
      return
    }
    setBusy(true)
    setError(null)
    const args = {
      prompt,
      workspace: runtimeWorkspace,
      ...(target ? { target } : {}),
      origin: { harness: 'clara-lab', agent: 'lab', kind: 'agent' },
    }
    try {
      let response = await callTool<{ run?: RunRow }>('clara_start', args)
      if (response.isError && needsAdapter(response.value)) {
        await registerAdapter(runtimeWorkspace)
        onNotice('Registered the clara-lab adapter automatically.')
        onPreflight()
        response = await callTool<{ run?: RunRow }>('clara_start', args)
      }
      if (response.isError) throw new Error(valueText(response.value))
      const run = response.value?.run
      if (run) {
        setSelectedID(run.id)
        await refreshStatus(run.id)
        setOpen(true)
        onNotice(`Started debug run #${run.id}.`)
      }
      setPrompt('')
      await refreshRuns()
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }

  const pullNext = async (runID: number): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await callTool('clara_next', { run_id: runID, limit: 8 })
      await refreshStatus(runID)
      await refreshRuns()
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }

  const changed = (runID: number): void => {
    setSelectedID(runID)
    void refreshStatus(runID)
    void refreshRuns()
  }

  const cancel = async (runID: number): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await callTool('clara_cancel', {
        run_id: runID,
        reason: 'cancelled from Clara Lab review',
      })
      await refreshStatus(runID)
      await refreshRuns()
      onNotice(`Debug run #${runID} cancelled.`)
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
      setCancelTarget(undefined)
    }
  }

  const toggleHeartbeat = async (): Promise<void> => {
    try {
      await setHeartbeat(!(stream.snapshot?.heartbeat ?? true))
    } catch (cause) {
      setError(message(cause))
    }
  }

  return (
    <section className={`debug-dock panel ${open ? 'open' : 'collapsed'}`}>
      <header className="debug-dock-head">
        <div className="debug-dock-title">
          <Text as="span" variant="inherit" weight="semibold" overline className="view-kicker">
            Debug
          </Text>
          <div className="debug-dock-title-row">
            <Heading level={2}>Test run</Heading>
            {selected ? (
              <StatusBadge tone={statusTone(selected.state)}>{selected.state}</StatusBadge>
            ) : null}
            {selected && isDebugRun(selected) ? (
              <StatusBadge tone="warning">debug</StatusBadge>
            ) : null}
            {totalSteps ? (
              <Text as="span" variant="inherit" className="chip">
                {doneSteps}/{totalSteps} steps
              </Text>
            ) : selected ? (
              <Text as="span" variant="inherit" className="chip">
                {doneSteps} step{doneSteps === 1 ? '' : 's'} done
              </Text>
            ) : null}
          </div>
          <Text as="p" variant="inherit" tone="muted">
            Start a lab run and step through it here. Runs is for read-only observation.
          </Text>
        </div>
        <div className="debug-dock-actions">
          {selectedID ? (
            <Button type="button" onClick={() => onOpenRun(selectedID)} variant="ghost" size="xs">
              Open in Runs
            </Button>
          ) : null}
          <Button type="button" onClick={() => setOpen(!open)} variant="ghost" size="xs">
            {open ? 'Collapse' : 'Expand'}
          </Button>
        </div>
      </header>

      {open ? (
        <div className="debug-dock-body">
          <section className="run-start debug-launch">
            <div className="run-start-head">
              <div>
                <Heading level={3}>Start a debug run</Heading>
                <Text as="p" variant="inherit" tone="muted">
                  Target <Strong>{target || 'Entry router'}</Strong> · workspace{' '}
                  <InlineCode>{runtimeWorkspace || 'waiting for the engine'}</InlineCode>
                </Text>
              </div>
            </div>
            {!runnable ? (
              <Notice tone="info">
                This is a wrapper preview. Select a pipeline target to start a run; the router
                inserts that pipeline at the slot.
              </Notice>
            ) : null}
            <div className="run-start-row">
              <Textarea
                ref={promptRef}
                className="run-start-textarea"
                rows={2}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="What should the pipeline work on?"
                disabled={!runnable}
              />
              <Button
                type="button"
                onClick={() => void start()}
                disabled={busy || !prompt.trim() || !runnable}
                className="run-start-button"
                variant="default"
              >
                <Icon name="play" size={14} />
                Start debug run
              </Button>
            </div>
            <div className="run-start-meta">
              <Label className="check font-normal leading-normal">
                <Checkbox
                  checked={pauseAfterStep}
                  onCheckedChange={(value) => onPauseAfterStepChange(value === true)}
                />
                Pause after each step
              </Label>
              <Text as="span" variant="inherit" tone="muted">
                Origin is recorded as <InlineCode>clara-lab / lab / agent</InlineCode>.
              </Text>
              {preflight?.host.strict && !preflight.adapter.ok ? (
                <Text as="span" variant="inherit" className="tone-warn">
                  This pipeline is strict. The lab will register its adapter when you start.{' '}
                  <Button
                    type="button"
                    variant="link"
                    className="inline h-auto p-0 text-inherit"
                    onClick={onOpenSettings}
                  >
                    Settings
                  </Button>
                </Text>
              ) : null}
            </div>
          </section>

          {friendly ? (
            <Notice tone="danger" title={`${friendly.title}.`}>
              {friendly.detail}
              {friendly.hint ? (
                <Text as="div" variant="caption" className="mt-1">
                  {friendly.hint}
                </Text>
              ) : null}
            </Notice>
          ) : null}

          {debug.length ? (
            <div className="debug-run-picker">
              <Label className="items-stretch font-normal leading-normal">
                Debug run
                <Select
                  value={selectedID ? String(selectedID) : undefined}
                  onValueChange={(value) => setSelectedID(Number(value))}
                >
                  <SelectTrigger className="debug-run-select">
                    <SelectValue placeholder="Select a debug run…" />
                  </SelectTrigger>
                  <SelectContent>
                    {debug.map((run) => (
                      <SelectItem key={run.id} value={String(run.id)}>
                        #{run.id} {run.target} · {run.state}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Label>
              {selected ? (
                <div className="chips">
                  <Text as="span" variant="inherit" className="chip">
                    {selected.pipeline_ref}
                  </Text>
                  <Text as="span" variant="inherit" className="chip">
                    {dateTime(selected.created_at)}
                  </Text>
                  {selected.hash ? (
                    <Text as="span" variant="inherit" className="chip">
                      pinned {selected.hash.slice(0, 12)}
                    </Text>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {selectedStatus && selected ? (
            <>
              <div className="debug-run-head">
                <div>
                  <div className="work-title">
                    <Heading level={3}>Run #{selected.id}</Heading>
                    <Text as="span" variant="inherit" tone="muted">
                      {selected.target}
                    </Text>
                  </div>
                  <Text as="div" variant="inherit" tone="muted">
                    {short(selected.prompt, 180)}
                  </Text>
                </div>
                <div className="debug-run-actions">
                  {currentStep ? (
                    <Text as="span" variant="inherit" className="chip">
                      {currentStep.name} · {currentStep.status}
                    </Text>
                  ) : (
                    <Text as="span" variant="inherit" className="chip">
                      no current step
                    </Text>
                  )}
                  {currentActive ? (
                    <Button
                      type="button"
                      onClick={() => void pullNext(selected.id)}
                      disabled={busy}
                      variant="ghost"
                      size="xs"
                    >
                      Pull next
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    onClick={() => setCancelTarget(selected.id)}
                    disabled={busy || !currentActive}
                    variant="destructive"
                    size="xs"
                  >
                    <Icon name="stop" size={13} />
                    Cancel run
                  </Button>
                </div>
              </div>

              {selectedStatus.run.error ? (
                <Notice tone="danger">{selectedStatus.run.error}</Notice>
              ) : null}

              {work.length ? (
                work.map((record, index) => (
                  <WorkOrderCard
                    key={record.key}
                    record={record}
                    autoRun={!pauseAfterStep}
                    primary={index === 0}
                    onChanged={changed}
                    onNotice={onNotice}
                  />
                ))
              ) : (
                <EmptyState>
                  {currentActive
                    ? 'No step is claimed. Use Pull next to claim ready work.'
                    : selectedStatus.run.state === 'completed'
                      ? 'Run complete. Start another debug run or open this one in Runs.'
                      : `Run ${selectedStatus.run.state}.`}
                </EmptyState>
              )}

              <Disclosure className="advanced-panel debug-advanced">
                <DisclosureSummary>
                  <Text as="span" variant="inherit" weight="semibold">
                    Harness controls
                  </Text>
                </DisclosureSummary>
                <div className="actions">
                  <Button
                    type="button"
                    onClick={() => void toggleHeartbeat()}
                    variant="outline"
                    size="xs"
                  >
                    {heartbeat ? 'Pause heartbeats' : 'Resume heartbeats'}
                  </Button>
                </div>
                <Text as="div" variant="inherit" tone="muted">
                  Heartbeat holds the lease while you type. Pausing it lets the watchdog retry the
                  step after the stall threshold.
                </Text>
              </Disclosure>
            </>
          ) : (
            <Text as="div" variant="inherit" tone="muted" className="debug-empty">
              <Icon name="runs" size={22} />
              <Text as="span" variant="inherit">
                {debug.length
                  ? 'Start a debug run above, or pick an earlier run from the dropdown.'
                  : 'Start a debug run above to claim the first work order.'}
              </Text>
            </Text>
          )}
        </div>
      ) : null}
      <ConfirmDialog
        open={cancelTarget !== undefined}
        title={
          cancelTarget !== undefined ? `Cancel debug run #${cancelTarget}` : 'Cancel debug run'
        }
        description={
          cancelTarget !== undefined
            ? `Cancel debug run #${cancelTarget} and all of its children?`
            : ''
        }
        confirmLabel="Cancel run"
        pendingLabel="Cancelling…"
        pending={busy}
        danger
        onOpenChange={(next) => {
          if (!next) setCancelTarget(undefined)
        }}
        onConfirm={() => {
          if (cancelTarget !== undefined && !busy) void cancel(cancelTarget)
        }}
      />
    </section>
  )
}
