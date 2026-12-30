import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { Notice } from '@clara/ui/patterns/notice'
import { Button } from '@clara/ui/components/button'
import { Heading, InlineCode, Strong, Text } from '@clara/ui/components/typography'
import { ApiError, getDiff, getRuns, preview, type DiffResponse } from '../api'
import type { CompiledNode, LabPreviewResult, PreflightResult, RunRow } from '../types'
import type { LabStream } from '../useLab'
import { DebugDock } from './DebugDock'
import { DetailPanel } from './DetailPanel'
import { Diagnostics } from './Diagnostics'
import { Icon } from './Icon'
import { PipelineGraph } from './PipelineGraph'
import { PipelineTree } from './PipelineTree'
import { short } from '../lib/format'
import { friendlyError } from '../lib/errors'
import { isDebugRun } from '../lib/runs'
import { findCompiledNode } from '../lib/tree'

export function Preview({
  stream,
  hostWorkspace,
  runtimeWorkspace,
  target,
  onTargetChange,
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
}: {
  stream: LabStream
  hostWorkspace: string
  runtimeWorkspace: string
  target: string
  onTargetChange: (target: string) => void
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
}) {
  const [result, setResult] = useState<LabPreviewResult | null>(null)
  const [selected, setSelected] = useState<CompiledNode | undefined>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloaded, setReloaded] = useState(false)
  const [sourcePath, setSourcePath] = useState<string | undefined>()
  const [runs, setRuns] = useState<RunRow[]>([])
  const [runID, setRunID] = useState<number | undefined>()
  const [diff, setDiff] = useState<DiffResponse | null>(null)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [debugSignal, setDebugSignal] = useState(0)
  const [treeCollapsed, setTreeCollapsed] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)

  const seenPreview = useRef(0)

  const load = useCallback(async (nextWorkspace: string, nextTarget: string) => {
    setLoading(true)
    setError(null)
    setDiff(null)
    try {
      const value = await preview({
        workspace: nextWorkspace,
        ...(nextTarget ? { target: nextTarget } : {}),
      })
      setResult(value)
      setSelected((current) => {
        if (!value.compiled) return undefined
        if (!current) return value.compiled.root
        return findCompiledNode(value.compiled.root, current.path) ?? value.compiled.root
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active || !hostWorkspace) return
    const timer = window.setTimeout(() => void load(hostWorkspace, target), 350)
    return () => window.clearTimeout(timer)
  }, [active, hostWorkspace, target, load])

  useEffect(() => {
    if (!seenPreview.current) {
      seenPreview.current = stream.previewRevision
      return
    }
    if (stream.previewRevision === seenPreview.current) return
    seenPreview.current = stream.previewRevision
    if (!active || !hostWorkspace) return
    void load(hostWorkspace, target).then(() => {
      setReloaded(true)
      window.setTimeout(() => setReloaded(false), 1800)
    })
  }, [stream.previewRevision, active, hostWorkspace, target, load])

  const chooseTarget = (value: string): void => {
    onTargetChange(value)
  }

  const loadRuns = async (): Promise<void> => {
    try {
      const value = await getRuns()
      const list = Array.isArray(value.value) ? value.value : []
      setRuns(list)
      if (list.length && runID === undefined) setRunID(list[0].id)
    } catch (cause) {
      setDiffError(cause instanceof ApiError ? cause.message : String(cause))
    }
  }

  const compare = async (): Promise<void> => {
    if (!runID) return
    setDiffLoading(true)
    setDiffError(null)
    try {
      const value = await getDiff({
        run_id: runID,
        workspace: hostWorkspace,
        ...(target ? { target } : {}),
      })
      setDiff(value)
    } catch (cause) {
      setDiffError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDiffLoading(false)
    }
  }

  const selectNode = (node: CompiledNode): void => {
    setSelected(node)
    setSourcePath(undefined)
    setDetailOpen(true)
  }

  const diagnostics = result?.diagnostics ?? []
  const compiled = result?.compiled
  const otherTargets = result?.targets.filter((item) => item.ref !== '') ?? []
  const pipelineInfo =
    target === ''
      ? result?.selected
      : (otherTargets.find((item) => item.ref === target) ?? result?.selected)
  const wrapperPreview = pipelineInfo?.kind === 'wrapper'
  const friendly = error ? friendlyError(error, 'host') : null
  const errorCount = diagnostics.filter((item) => item.severity === 'error').length
  const warningCount = diagnostics.filter((item) => item.severity === 'warning').length

  useEffect(() => {
    if (errorCount) setDiagnosticsOpen(true)
  }, [errorCount])

  return (
    <div className="view preview-view flex h-full min-h-0 max-w-none flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 pb-2">
        <div className="min-w-0">
          <Text as="div" variant="inherit" weight="semibold" overline className="view-kicker">
            Review
          </Text>
          <Heading level={1}>Pipeline review</Heading>
          <Text as="p" variant="caption" tone="muted">
            {wrapperPreview
              ? 'Wrapper preview — the routed pipeline runs in the slot at runtime.'
              : (pipelineInfo?.description ??
                'Inspect the compiled graph, select a step, and drive a debug run below.')}
          </Text>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {reloaded ? (
            <Text
              as="span"
              variant="micro"
              className="rounded-control border border-status-success/40 bg-status-success/10 px-2 py-1 text-status-success"
            >
              files changed · reloaded
            </Text>
          ) : null}
          <Button
            type="button"
            onClick={() => {
              setCompareOpen(true)
              if (!runs.length) void loadRuns()
            }}
            disabled={wrapperPreview}
            title={
              wrapperPreview
                ? 'Wrapper previews run with the routed pipeline in place of the slot.'
                : undefined
            }
            variant="outline"
          >
            Compare run
          </Button>
          <Button
            type="button"
            onClick={() => void load(hostWorkspace, target)}
            disabled={loading || !hostWorkspace}
            variant="outline"
          >
            <Icon name="refresh" size={14} />
            {loading ? 'Loading…' : 'Reload'}
          </Button>
          <Button
            type="button"
            onClick={() => setDebugSignal((value) => value + 1)}
            disabled={!compiled || wrapperPreview}
            title={
              wrapperPreview
                ? 'Select a pipeline target to start a run; the wrapper is applied by the router.'
                : undefined
            }
            variant="default"
          >
            <Icon name="play" size={14} />
            Run this pipeline
          </Button>
        </div>
      </header>

      {!hostWorkspace ? (
        <Notice tone="warning" className="mb-2 shrink-0">
          No workspace selected.{' '}
          <Button
            type="button"
            variant="link"
            className="inline h-auto p-0"
            onClick={onOpenSettings}
          >
            Choose one in Settings
          </Button>
          .
        </Notice>
      ) : null}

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

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-popover border bg-card">
        <PipelineTree
          packages={result?.catalog?.packages ?? []}
          targets={result?.targets ?? []}
          selected={target}
          onSelect={chooseTarget}
          collapsed={treeCollapsed}
          onToggle={() => setTreeCollapsed((value) => !value)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
            <div className="min-w-0">
              <Text as="div" variant="caption" weight="semibold" className="truncate">
                {compiled ? (pipelineInfo?.label ?? 'Compiled pipeline') : 'Compiled pipeline'}
              </Text>
              <Text
                as="div"
                variant="micro"
                tone="muted"
                className="flex flex-wrap items-center gap-1.5"
              >
                {target === '' ? (
                  <Text as="span" variant="inherit">
                    Entry router — chooses a pipeline at runtime.
                  </Text>
                ) : null}
                {wrapperPreview ? (
                  <Text as="span" variant="inherit">
                    Wrapper-only preview — the routed pipeline replaces the slot at runtime.
                  </Text>
                ) : null}
                {pipelineInfo?.wrappedBy && target ? (
                  <Text
                    as="span"
                    variant="inherit"
                    title="Explicit targets run directly; preview the entry to see the wrapper."
                  >
                    Routed wrap: <InlineCode>{pipelineInfo.wrappedBy}</InlineCode>
                  </Text>
                ) : null}
                {compiled ? <InlineCode>{compiled.hash}</InlineCode> : null}
                {result?.stats ? (
                  <Text as="span" variant="inherit">
                    {result.stats.nodes} nodes · {result.stats.agents} agents ·{' '}
                    {result.stats.scripts} scripts · {result.stats.routes} routes
                  </Text>
                ) : null}
              </Text>
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              {diagnostics.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-auto rounded-control border px-2 py-0.5 font-normal text-muted-foreground hover:state-hover hover:text-foreground"
                  onClick={() => setDiagnosticsOpen((value) => !value)}
                  aria-expanded={diagnosticsOpen}
                >
                  {diagnosticsOpen ? 'Hide diagnostics' : 'Diagnostics'}
                </Button>
              ) : null}
              {errorCount ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-auto rounded-control border border-status-danger/40 bg-status-danger/10 px-2 py-0.5 font-normal text-status-danger hover:bg-status-danger/15 hover:text-status-danger"
                  onClick={() => setDiagnosticsOpen(true)}
                >
                  {errorCount} error{errorCount === 1 ? '' : 's'}
                </Button>
              ) : null}
              {warningCount ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-auto rounded-control border border-status-warning/40 bg-status-warning/10 px-2 py-0.5 font-normal text-status-warning hover:bg-status-warning/15 hover:text-status-warning"
                  onClick={() => setDiagnosticsOpen(true)}
                >
                  {warningCount} warning{warningCount === 1 ? '' : 's'}
                </Button>
              ) : null}
              {compiled?.root.enforcement ? (
                <Text
                  as="span"
                  variant="micro"
                  tone="muted"
                  className="rounded-control border px-2 py-0.5"
                >
                  {compiled.root.enforcement}
                </Text>
              ) : null}
            </div>
          </div>

          {diagnostics.length && diagnosticsOpen ? (
            <div className="max-h-40 shrink-0 overflow-auto border-b px-3 py-2">
              <Diagnostics
                diagnostics={diagnostics}
                onOpenSource={(path) => {
                  setSourcePath(path)
                  setDetailOpen(true)
                }}
              />
            </div>
          ) : null}

          <div className="min-h-0 flex-1">
            {compiled ? (
              <PipelineGraph
                root={compiled.root}
                packages={result?.catalog?.packages ?? []}
                selected={selected}
                onSelect={selectNode}
                rootBadge={wrapperPreview ? '' : 'Entry'}
              />
            ) : (
              <Text
                as="div"
                variant="body"
                tone="muted"
                className="grid h-full place-items-center p-6"
              >
                Fix the diagnostics above to compile this target.
              </Text>
            )}
          </div>
        </div>
      </div>

      <DetailPanel
        node={selected}
        root={compiled?.root}
        collapsed={!detailOpen}
        onToggle={() => setDetailOpen((value) => !value)}
        sourceOverride={sourcePath}
        onClearSource={() => setSourcePath(undefined)}
        onSelectNode={selectNode}
      />

      <DebugDock
        stream={stream}
        runtimeWorkspace={runtimeWorkspace}
        target={target}
        pauseAfterStep={pauseAfterStep}
        onPauseAfterStepChange={onPauseAfterStepChange}
        active={active}
        preflight={preflight}
        onPreflight={onPreflight}
        onOpenSettings={onOpenSettings}
        onNotice={onNotice}
        onOpenRun={onOpenRun}
        focusRunID={focusRunID}
        onFocusHandled={onFocusHandled}
        expandSignal={debugSignal}
        runnable={!wrapperPreview}
      />

      <Dialog open={compareOpen} onOpenChange={setCompareOpen}>
        <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Compare with a pinned run</DialogTitle>
            <DialogDescription>
              Current files against the snapshot a run started with.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={runID ? String(runID) : undefined}
              onValueChange={(value) => setRunID(Number(value))}
            >
              <SelectTrigger className="min-w-64">
                <SelectValue placeholder="Select a run…" />
              </SelectTrigger>
              <SelectContent>
                {runs.map((run) => (
                  <SelectItem key={run.id} value={String(run.id)}>
                    #{run.id} {run.target} · {run.state}
                    {isDebugRun(run) ? ' · debug' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" onClick={() => void loadRuns()} variant="outline">
              Refresh runs
            </Button>
            <Button
              type="button"
              onClick={() => void compare()}
              disabled={!runID || diffLoading}
              variant="default"
            >
              {diffLoading ? 'Comparing…' : 'Compare'}
            </Button>
          </div>
          {diffError ? <Notice tone="danger">{diffError}</Notice> : null}
          {diff ? (
            <div className="diff">
              <Text as="div" variant="inherit" font="mono" tone="muted" className="stats">
                <Text as="span" variant="inherit" font="mono">
                  current {short(diff.currentHash, 22)}
                </Text>
                <Text as="span" variant="inherit" font="mono">
                  run {short(diff.runHash ?? '—', 22)}
                </Text>
                <Text as="span" variant="inherit" font="mono">
                  {diff.diff.summary.added} added
                </Text>
                <Text as="span" variant="inherit" font="mono">
                  {diff.diff.summary.removed} removed
                </Text>
                <Text as="span" variant="inherit" font="mono">
                  {diff.diff.summary.changed} changed
                </Text>
                <Text as="span" variant="inherit" font="mono">
                  {diff.diff.summary.unchanged} unchanged
                </Text>
              </Text>
              {diff.diff.changes.length ? (
                <div className="diff-list">
                  {diff.diff.changes.map((change) => (
                    <Disclosure key={change.path} className={`diff-item diff-${change.kind}`}>
                      <DisclosureSummary>
                        <Text
                          as="span"
                          variant="micro"
                          className={`rounded-control border px-2 py-0.5 ${
                            change.kind === 'added'
                              ? 'border-status-success/40 text-status-success'
                              : change.kind === 'removed'
                                ? 'border-status-danger/40 text-status-danger'
                                : 'border-status-warning/40 text-status-warning'
                          }`}
                        >
                          {change.kind}
                        </Text>
                        <InlineCode>{change.path}</InlineCode>
                        {compiled ? (
                          <Button
                            type="button"
                            variant="link"
                            size="xs"
                            className="inline h-auto p-0"
                            onClick={(event) => {
                              event.preventDefault()
                              const node = findCompiledNode(compiled.root, change.path)
                              if (node) {
                                selectNode(node)
                                setCompareOpen(false)
                              }
                            }}
                          >
                            select
                          </Button>
                        ) : null}
                      </DisclosureSummary>
                      {change.fields.length ? (
                        <div className="field-diff">
                          {change.fields.map((field) => (
                            <div key={field.field} className="field-diff-row">
                              <Strong>{field.field}</Strong>
                              <Text
                                as="div"
                                variant="inherit"
                                font="mono"
                                className="field-diff-value"
                              >
                                <Text as="span" variant="inherit" tone="muted">
                                  run
                                </Text>{' '}
                                {short(field.before, 220)}
                              </Text>
                              <Text
                                as="div"
                                variant="inherit"
                                font="mono"
                                className="field-diff-value"
                              >
                                <Text as="span" variant="inherit" tone="muted">
                                  now
                                </Text>{' '}
                                {short(field.after, 220)}
                              </Text>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </Disclosure>
                  ))}
                </div>
              ) : (
                <Text as="div" variant="body" tone="muted" className="p-4">
                  The current files match the pinned run snapshot.
                </Text>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
