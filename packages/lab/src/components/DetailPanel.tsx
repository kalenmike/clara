import { useEffect, useMemo, useState } from 'react'
import { CaretDownIcon, CaretUpIcon, CircleDashedIcon } from '@phosphor-icons/react'
import { computeBudget } from '@clara/policy'
import { Button } from '@clara/ui/components/button'
import { Notice } from '@clara/ui/patterns/notice'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import {
  CodeBlock,
  Heading,
  InlineCode,
  List,
  ListItem,
  Strong,
  Text,
} from '@clara/ui/components/typography'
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
          className="grid place-items-center rounded-control text-muted-foreground hover:state-hover hover:text-foreground"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand detail panel' : 'Collapse detail panel'}
          title={collapsed ? 'Expand details' : 'Collapse details'}
        >
          {collapsed ? <CaretUpIcon className="size-4" /> : <CaretDownIcon className="size-4" />}
        </Button>
        <Text as="span" variant="micro" tone="muted" weight="semibold" overline>
          Detail
        </Text>
        {node ? (
          <>
            <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>
            <Text as="span" variant="caption" weight="semibold" className="min-w-0 truncate">
              {node.title}
            </Text>
            {node.path && node.path !== node.packageId ? (
              <Text
                as="span"
                variant="micro"
                font="mono"
                tone="muted"
                className="hidden min-w-0 truncate md:inline"
              >
                {node.path}
              </Text>
            ) : null}
            {node.packageId ? (
              <Text
                as="span"
                variant="micro"
                tone="muted"
                className="hidden rounded-control border px-1.5 py-0.5 lg:inline"
              >
                {node.packageId}
              </Text>
            ) : null}
          </>
        ) : step ? (
          <>
            <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>
            <Text as="span" variant="caption" weight="semibold" className="min-w-0 truncate">
              {step.name}
            </Text>
            <Text
              as="span"
              variant="micro"
              font="mono"
              tone="muted"
              className="hidden min-w-0 truncate md:inline"
            >
              {step.path}
            </Text>
          </>
        ) : (
          <Text as="span" variant="caption" tone="muted" className="truncate">
            Select a graph node to inspect it
          </Text>
        )}
        {step ? (
          <Text as="span" variant="micro" tone="muted" className="shrink-0">
            attempt {step.attempt}/{step.max_attempts}
          </Text>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {stepLoading ? (
            <Text as="span" variant="micro" tone="muted" className="animate-pulse">
              loading step…
            </Text>
          ) : null}
          {node?.declared?.length ? (
            <div className="hidden flex-wrap gap-1 lg:flex">
              {node.declared.map((field) => (
                <Text
                  key={field}
                  as="span"
                  variant="micro"
                  tone="muted"
                  className="rounded-control border bg-muted/50 px-1.5 py-0.5"
                >
                  {field}
                </Text>
              ))}
            </div>
          ) : null}
          {node ? <CopyButton value={node} label="Copy JSON" /> : null}
        </div>
      </header>

      {!collapsed ? (
        <div className="min-h-0 border-t">
          {step ? (
            <Text
              as="div"
              variant="micro"
              tone="muted"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/25 px-3 py-1.5"
            >
              <Text as="span" variant="inherit">
                attempt {step.attempt}/{step.max_attempts}
              </Text>
              <Text as="span" variant="inherit">
                {modelLabel(step.model, step.provider)}
              </Text>
              <Text as="span" variant="inherit">
                {step.turns} turns · {formatTokens(step.tokens)} tokens · {step.tool_calls} tool
                calls · {step.violations} violations
              </Text>
              <Text as="span" variant="inherit">
                lease {step.lease_owner ?? '—'}
              </Text>
              <Text as="span" variant="inherit">
                heartbeat {step.heartbeat_at ? clock(step.heartbeat_at) : '—'}
              </Text>
            </Text>
          ) : null}
          {step?.error ? (
            <div className="border-b px-3 py-2">
              <Notice tone="danger">{step.error}</Notice>
            </div>
          ) : null}
          {node?.slot ? (
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="flex items-start gap-2 border-b bg-muted/25 px-3 py-2"
            >
              <CircleDashedIcon
                className="mt-0.5 size-3.5 shrink-0 text-indigo-500"
                aria-hidden="true"
              />
              <Text as="span" variant="inherit">
                This is a runtime slot. The routed pipeline&apos;s steps run here when the wrapper
                is applied. Select a pipeline target to inspect its steps.
              </Text>
            </Text>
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
                        <Text as="span" variant="inherit" tone="muted">
                          script · timeout {node.script?.timeoutSeconds ?? 'default'}s ·{' '}
                          {node.script?.resultMode ?? 'auto'} result
                        </Text>
                        <CopyButton value={node.script?.command ?? ''} label="Copy command" />
                      </div>
                      <CodeBlock className="contents" preClassName="prompt">
                        {node.script?.command ?? '(no command)'}
                      </CodeBlock>
                    </div>
                  ) : (
                    <div className="inspector-body">
                      <div className="row-between">
                        <Text as="span" variant="inherit" tone="muted">
                          prompt source: {node.promptSource ?? 'inherited'} · model:{' '}
                          {modelLabel(node.model, node.provider)}
                        </Text>
                        <CopyButton value={prompt} label="Copy prompt" />
                      </div>
                      <CodeBlock className="contents" preClassName="prompt">
                        {prompt || '(no prompt)'}
                      </CodeBlock>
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
                    <Heading level={4}>Effective policy</Heading>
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
                    <Heading level={4}>Declared limits</Heading>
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
                              <InlineCode>{route.when}</InlineCode>
                              <Text as="span" variant="inherit" tone="muted">
                                → {route.run}
                              </Text>
                            </div>
                            <Text as="div" variant="inherit">
                              {route.criteria ?? route.description ?? 'No criteria.'}
                            </Text>
                            {route.target ? (
                              <Text as="div" variant="inherit" tone="muted">
                                target: {route.target.path}
                              </Text>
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
                        <Text as="span" variant="caption" tone="muted">
                          Diagnostic source
                        </Text>
                        <Button
                          type="button"
                          variant="link"
                          size="xs"
                          className="h-auto p-0"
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
          <Heading level={4}>Step inputs</Heading>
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

      <Heading level={4}>{step ? 'Declared inputs' : 'Inputs'}</Heading>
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
                  <Strong>{label}</Strong>
                  {target ? (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      className="muted h-auto justify-start p-0 font-normal hover:text-foreground hover:underline"
                      onClick={() => onSelectNode(target)}
                    >
                      {target.kind} · {target.title}
                    </Button>
                  ) : (
                    <Text as="span" variant="inherit" tone="muted">
                      unresolved step
                    </Text>
                  )}
                </div>
                <InlineCode>{path}</InlineCode>
              </div>
            )
          })}
        </div>
      ) : (
        <Text as="div" variant="inherit" tone="muted">
          No inputs are declared.
        </Text>
      )}

      <Heading level={4}>{step ? 'Declared artifacts' : 'Artifacts'}</Heading>
      {artifacts.length ? (
        <List className="input-artifacts">
          {artifacts.map(([label, path]) => (
            <ListItem key={`${label}:${path}`}>
              <Strong>{label}</Strong> <InlineCode>{path}</InlineCode>
            </ListItem>
          ))}
        </List>
      ) : (
        <Text as="div" variant="inherit" tone="muted">
          No artifacts are declared.
        </Text>
      )}

      <Text as="div" variant="inherit" tone="muted" className="inputs-note">
        Input results appear in Runs after the referenced steps execute.
      </Text>
    </div>
  )
}
