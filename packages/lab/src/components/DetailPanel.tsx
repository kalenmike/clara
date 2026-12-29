import { useEffect, useMemo, useState } from 'react'
import { CaretDownIcon, CaretUpIcon, CircleDashedIcon } from '@phosphor-icons/react'
import { computeBudget } from '@clara/policy'
import { Button } from '@clara/ui/components/button'
import { Notice } from '@clara/ui/patterns/notice'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { cn } from '@clara/ui/lib/utils'
import type { CompiledNode, StepDetail } from '../types'
import { clock, formatTokens, modelLabel, parseMaybeJson, statusTone } from '../lib/format'
import { findCompiledNode } from '../lib/tree'
import { InputList } from './Inputs'
import { JsonView, CopyButton } from './Json'
import { SourceView } from './SourceView'
import { StepResult } from './StepResult'

const TABS = ['prompt', 'result', 'inputs', 'policy', 'limits', 'routes', 'source', 'raw'] as const
type Tab = (typeof TABS)[number]

const TAB_LABELS: Record<Tab, string> = {
  prompt: 'Prompt',
  result: 'Result',
  inputs: 'Inputs',
  policy: 'Policy',
  limits: 'Limits',
  routes: 'Routes',
  source: 'Source',
  raw: 'Raw',
}

export function DetailPanel({
  node,
  root,
  step,
  stepLoading,
  collapsed,
  onToggle,
  sourceOverride,
  onClearSource,
  onSelectNode,
}: {
  node?: CompiledNode
  root?: CompiledNode
  step?: StepDetail
  stepLoading?: boolean
  collapsed: boolean
  onToggle: () => void
  sourceOverride?: string
  onClearSource?: () => void
  onSelectNode: (node: CompiledNode) => void
}) {
  const [tab, setTab] = useState<Tab>('prompt')
  const budget = useMemo(() => (node ? computeBudget(node.limits, 1) : undefined), [node])
  const tone =
    node?.kind === 'agent'
      ? 'info'
      : node?.kind === 'script'
        ? 'success'
        : node?.kind === 'router' || node?.name.startsWith('wrapper:')
          ? 'warning'
          : 'success'
  const label = node?.slot ? 'slot' : node?.name.startsWith('wrapper:') ? 'wrapper' : node?.kind
  const badgeTone = step ? statusTone(step.status) : tone
  const badgeLabel = node ? label : step?.type
  const tabs: readonly Tab[] = step ? TABS : TABS.filter((name) => name !== 'result')
  const prompt = step?.prompt ?? node?.prompt ?? ''
  const policy = step?.policy ? parseMaybeJson(step.policy) : node?.policy
  const limits = step?.limits ? parseMaybeJson(step.limits) : node?.limits
  const raw = step ?? node

  useEffect(() => {
    if (!sourceOverride) return
    setTab('source')
  }, [sourceOverride])

  useEffect(() => {
    if (!step && tab === 'result') setTab('prompt')
  }, [step, tab])

  return (
    <section className="detail-panel flex min-h-0 shrink-0 flex-col border-t bg-card">
      <header className="flex shrink-0 items-center gap-2 px-3 py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="grid place-items-center rounded-md text-muted-foreground hover:state-hover hover:text-foreground"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand detail panel' : 'Collapse detail panel'}
          title={collapsed ? 'Expand details' : 'Collapse details'}
        >
          {collapsed ? <CaretUpIcon className="size-4" /> : <CaretDownIcon className="size-4" />}
        </Button>
        <span className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Detail
        </span>
        {node ? (
          <>
            <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>
            <span className="min-w-0 truncate text-xs font-semibold">{node.title}</span>
            {node.path && node.path !== node.packageId ? (
              <span className="hidden min-w-0 truncate font-mono text-[10px] text-muted-foreground md:inline">
                {node.path}
              </span>
            ) : null}
            {node.packageId ? (
              <span className="hidden rounded-full border px-1.5 py-0.5 text-[9px] text-muted-foreground lg:inline">
                {node.packageId}
              </span>
            ) : null}
          </>
        ) : step ? (
          <>
            <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>
            <span className="min-w-0 truncate text-xs font-semibold">{step.name}</span>
            <span className="hidden min-w-0 truncate font-mono text-[10px] text-muted-foreground md:inline">
              {step.path}
            </span>
          </>
        ) : (
          <span className="truncate text-xs text-muted-foreground">
            Select a graph node to inspect it
          </span>
        )}
        {step ? (
          <span className="shrink-0 text-[10px] text-muted-foreground">
            attempt {step.attempt}/{step.max_attempts}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {stepLoading ? (
            <span className="animate-pulse text-[10px] text-muted-foreground">loading step…</span>
          ) : null}
          {node?.declared?.length ? (
            <div className="hidden flex-wrap gap-1 lg:flex">
              {node.declared.map((field) => (
                <span
                  key={field}
                  className="rounded-full border bg-muted/50 px-1.5 py-0.5 text-[9px] text-muted-foreground"
                >
                  {field}
                </span>
              ))}
            </div>
          ) : null}
          {node ? <CopyButton value={node} label="Copy JSON" /> : null}
        </div>
      </header>

      {!collapsed ? (
        <div className="min-h-0 border-t">
          {step ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/25 px-3 py-1.5 text-[10px] text-muted-foreground">
              <span>
                attempt {step.attempt}/{step.max_attempts}
              </span>
              <span>{modelLabel(step.model, step.provider)}</span>
              <span>
                {step.turns} turns · {formatTokens(step.tokens)} tokens · {step.tool_calls} tool
                calls · {step.violations} violations
              </span>
              <span>lease {step.lease_owner ?? '—'}</span>
              <span>heartbeat {step.heartbeat_at ? clock(step.heartbeat_at) : '—'}</span>
            </div>
          ) : null}
          {step?.error ? (
            <div className="border-b px-3 py-2">
              <Notice tone="danger">{step.error}</Notice>
            </div>
          ) : null}
          {node?.slot ? (
            <div className="flex items-start gap-2 border-b bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
              <CircleDashedIcon
                className="mt-0.5 size-3.5 shrink-0 text-indigo-500"
                aria-hidden="true"
              />
              <span>
                This is a runtime slot. The routed pipeline&apos;s steps run here when the wrapper
                is applied. Select a pipeline target to inspect its steps.
              </span>
            </div>
          ) : null}
          {node ? (
            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value as Tab)}
              className="h-full gap-0"
            >
              <TabsList variant="line" className="w-full justify-start px-2">
                {tabs.map((name) => (
                  <TabsTrigger key={name} value={name}>
                    {TAB_LABELS[name]}
                  </TabsTrigger>
                ))}
              </TabsList>
              <div className="h-[min(30vh,300px)] overflow-auto p-3">
                <TabsContent value="prompt" className="m-0">
                  {node.kind === 'script' ? (
                    <div className="inspector-body">
                      <div className="row-between">
                        <span className="muted">
                          script · timeout {node.script?.timeoutSeconds ?? 'default'}s ·{' '}
                          {node.script?.resultMode ?? 'auto'} result
                        </span>
                        <CopyButton value={node.script?.command ?? ''} label="Copy command" />
                      </div>
                      <pre className="prompt">{node.script?.command ?? '(no command)'}</pre>
                    </div>
                  ) : (
                    <div className="inspector-body">
                      <div className="row-between">
                        <span className="muted">
                          prompt source: {node.promptSource ?? 'inherited'} · model:{' '}
                          {modelLabel(node.model, node.provider)}
                        </span>
                        <CopyButton value={prompt} label="Copy prompt" />
                      </div>
                      <pre className="prompt">{prompt || '(no prompt)'}</pre>
                    </div>
                  )}
                </TabsContent>

                {step ? (
                  <TabsContent value="result" className="m-0">
                    <div className="inspector-body">
                      <StepResult result={step.result} />
                    </div>
                  </TabsContent>
                ) : null}

                <TabsContent value="inputs" className="m-0">
                  <DetailInputs node={node} root={root} step={step} onSelectNode={onSelectNode} />
                </TabsContent>

                <TabsContent value="policy" className="m-0">
                  <div className="inspector-body">
                    {node.requires ? (
                      <KeyValue label="Requires">
                        {`${node.requires.adapter ?? 'any adapter'} · ${
                          node.requires.capabilities?.join(', ') ?? 'default capabilities'
                        }`}
                      </KeyValue>
                    ) : null}
                    <KeyValue label="Enforcement">{node.enforcement ?? 'observed'}</KeyValue>
                    <h4>Effective policy</h4>
                    <JsonView value={policy} empty="No policy is declared for this step." />
                  </div>
                </TabsContent>

                <TabsContent value="limits" className="m-0">
                  <div className="inspector-body">
                    <div className="grid two">
                      <KeyValue label="Turns">{budget?.turns ?? '—'}</KeyValue>
                      <KeyValue label="Tokens">{budget?.tokens ?? '—'}</KeyValue>
                      <KeyValue label="Tool calls">{budget?.maxToolCalls ?? '—'}</KeyValue>
                      <KeyValue label="Wall clock">
                        {`${budget?.wallClockSeconds ?? '—'}s`}
                      </KeyValue>
                      <KeyValue label="Max violations">{budget?.maxViolations ?? '—'}</KeyValue>
                      <KeyValue label="Retries">
                        {node.retries?.auto_attempts !== undefined
                          ? node.retries.auto_attempts
                          : 'default'}
                      </KeyValue>
                    </div>
                    <h4>Declared limits</h4>
                    <JsonView
                      value={limits}
                      empty="No limits are declared; budget defaults apply."
                    />
                  </div>
                </TabsContent>

                <TabsContent value="routes" className="m-0">
                  <div className="inspector-body">
                    {node.routes?.length ? (
                      <div className="route-list">
                        {node.routes.map((route) => (
                          <div key={route.when} className="route-item">
                            <div className="route-item-head">
                              <code>{route.when}</code>
                              <span className="muted">→ {route.run}</span>
                            </div>
                            <div>{route.criteria ?? route.description ?? 'No criteria.'}</div>
                            {route.target ? (
                              <div className="muted">target: {route.target.path}</div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState>This node has no routes.</EmptyState>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="source" className="m-0">
                  <div className="inspector-body">
                    {sourceOverride ? (
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">Diagnostic source</span>
                        <Button
                          type="button"
                          variant="link"
                          size="xs"
                          className="h-auto p-0 text-xs"
                          onClick={() => onClearSource?.()}
                        >
                          Show node source
                        </Button>
                      </div>
                    ) : null}
                    <SourceView path={sourceOverride ?? node.source} />
                  </div>
                </TabsContent>

                <TabsContent value="raw" className="m-0">
                  <div className="inspector-body">
                    <CopyButton value={raw} label="Copy JSON" />
                    <JsonView value={raw} />
                  </div>
                </TabsContent>
              </div>
            </Tabs>
          ) : (
            <div className="p-3">
              <EmptyState>
                Select a node in the graph to inspect its prompt, inputs, and policy.
              </EmptyState>
            </div>
          )}
        </div>
      ) : null}
    </section>
  )
}

function DetailInputs({
  node,
  root,
  step,
  onSelectNode,
}: {
  node: CompiledNode
  root?: CompiledNode
  step?: StepDetail
  onSelectNode: (node: CompiledNode) => void
}) {
  const inputs = Object.entries(node.inputs ?? {})
  const artifacts = Object.entries(node.artifacts ?? {})
  const request = node.request !== false

  return (
    <div className="inspector-body">
      {step ? (
        <>
          <h4>Step inputs</h4>
          <InputList
            inputs={step.inputs}
            artifacts={step.artifacts}
            empty="No inputs are recorded for this step."
          />
        </>
      ) : null}

      <KeyValue label="Request">
        {request ? 'Included as background' : 'Omitted (request: false)'}
      </KeyValue>

      <h4>{step ? 'Declared inputs' : 'Inputs'}</h4>
      {inputs.length ? (
        <div className="input-list">
          {inputs.map(([label, path]) => {
            const target = root ? findCompiledNode(root, path) : undefined
            return (
              <div
                className={cn('input-item', target && 'cursor-pointer')}
                key={`${label}:${path}`}
              >
                <div className="row-between">
                  <strong>{label}</strong>
                  {target ? (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      className="muted h-auto justify-start p-0 text-xs font-normal hover:text-foreground hover:underline"
                      onClick={() => onSelectNode(target)}
                    >
                      {target.kind} · {target.title}
                    </Button>
                  ) : (
                    <span className="muted">unresolved step</span>
                  )}
                </div>
                <code>{path}</code>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="muted">No inputs are declared.</div>
      )}

      <h4>{step ? 'Declared artifacts' : 'Artifacts'}</h4>
      {artifacts.length ? (
        <ul className="input-artifacts">
          {artifacts.map(([label, path]) => (
            <li key={`${label}:${path}`}>
              <strong>{label}</strong> <code>{path}</code>
            </li>
          ))}
        </ul>
      ) : (
        <div className="muted">No artifacts are declared.</div>
      )}

      <div className="muted inputs-note">
        Input results appear in Runs after the referenced steps execute.
      </div>
    </div>
  )
}
