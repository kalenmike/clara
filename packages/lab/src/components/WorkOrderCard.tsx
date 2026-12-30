import { useState } from 'react'
import { SectionCard } from '@clara/ui/patterns/section-card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Textarea } from '@clara/ui/components/textarea'
import { Input } from '@clara/ui/components/input'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { Notice } from '@clara/ui/patterns/notice'
import { Button } from '@clara/ui/components/button'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Label } from '@clara/ui/components/label'
import { CodeBlock, Heading, Strong, Text } from '@clara/ui/components/typography'
import { callTool, violation } from '../api'
import type { WorkRecord } from '../types'
import { friendlyError } from '../lib/errors'
import { modelLabel, parseMaybeJson, short } from '../lib/format'
import { InputList } from './Inputs'
import { JsonView } from './Json'

function numeric(value: string): number | undefined {
  if (!value.trim()) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

export function WorkOrderCard({
  record,
  autoRun,
  primary,
  onChanged,
  onNotice,
}: {
  record: WorkRecord
  autoRun: boolean
  primary: boolean
  onChanged: (runID: number) => void
  onNotice: (message: string) => void
}) {
  const order = record.order
  const isRouter = order.kind === 'router' && Boolean(order.routes?.length)
  const isScript = order.kind === 'script'
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [turns, setTurns] = useState('')
  const [tokens, setTokens] = useState('')
  const [toolCalls, setToolCalls] = useState('')
  const [violations, setViolations] = useState('')
  const [route, setRoute] = useState(order.routes?.[0]?.when ?? '')
  const [spawnCount, setSpawnCount] = useState('2')
  const [spawnPrompt, setSpawnPrompt] = useState(order.prompt ?? '')
  const [policyAction, setPolicyAction] = useState('write')
  const [policyTool, setPolicyTool] = useState('edit')
  const [policyResources, setPolicyResources] = useState('src/')
  const [policyCommand, setPolicyCommand] = useState('')
  const [policyNetwork, setPolicyNetwork] = useState('')
  const [decision, setDecision] = useState<unknown>(null)
  const [violationReason, setViolationReason] = useState('manual lab violation')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [showUsage, setShowUsage] = useState(false)

  const usage = (): Record<string, number> | undefined => {
    const value: Record<string, number> = {}
    const turnValue = numeric(turns)
    const tokenValue = numeric(tokens)
    const callValue = numeric(toolCalls)
    const violationValue = numeric(violations)
    if (turnValue !== undefined) value.turns = turnValue
    if (tokenValue !== undefined) value.tokens = tokenValue
    if (callValue !== undefined) value.toolCalls = callValue
    if (violationValue !== undefined) value.violations = violationValue
    return Object.keys(value).length ? value : undefined
  }

  const runAction = async (
    tool: string,
    args: Record<string, unknown>,
    success: string
  ): Promise<boolean> => {
    setBusy(true)
    setMessage(null)
    try {
      const response = await callTool(tool, args)
      if (response.isError) {
        setMessage(`The engine rejected the action: ${short(response.value)}`)
        return false
      }
      if (autoRun) {
        await callTool('clara_next', { run_id: order.run_id, limit: 8 }).catch(() => {})
      }
      onChanged(order.run_id)
      onNotice(success)
      return true
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause))
      return false
    } finally {
      setBusy(false)
    }
  }

  const complete = async (): Promise<void> => {
    const sent = await runAction(
      'clara_complete',
      {
        run_id: order.run_id,
        step_path: order.step_path,
        work_token: order.work_token,
        result: parseMaybeJson(result) ?? '',
        ...(usage() ? { usage: usage() } : {}),
      },
      autoRun ? 'Step complete. Continuing to the next step.' : 'Step complete.'
    )
    if (sent) setResult('')
  }

  const chooseRoute = async (): Promise<void> => {
    await runAction(
      'clara_route',
      {
        run_id: order.run_id,
        step_path: order.step_path,
        work_token: order.work_token,
        route,
      },
      autoRun ? `Routed to ${route}. Continuing.` : `Routed to ${route}.`
    )
  }

  const fail = async (): Promise<void> => {
    await runAction(
      'clara_fail',
      {
        run_id: order.run_id,
        step_path: order.step_path,
        work_token: order.work_token,
        error: error.trim() || 'lab failure',
        ...(usage() ? { usage: usage() } : {}),
      },
      'Failure recorded.'
    )
  }

  const spawn = async (): Promise<void> => {
    const count = Number(spawnCount)
    if (!Number.isInteger(count) || count < 1) {
      setMessage('Spawn count must be a whole number of at least 1.')
      return
    }
    await runAction(
      'clara_spawn',
      {
        run_id: order.run_id,
        step_path: order.step_path,
        work_token: order.work_token,
        count,
        prompt: spawnPrompt.trim() || order.prompt,
      },
      `Spawned ${count} worker(s).`
    )
  }

  const check = async (): Promise<void> => {
    setBusy(true)
    setDecision(null)
    try {
      const response = await callTool('clara_check', {
        run_id: order.run_id,
        step_path: order.step_path,
        action: policyAction,
        ...(policyTool ? { tool: policyTool } : {}),
        ...(policyResources.trim()
          ? {
              resources: policyResources
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean),
            }
          : {}),
        ...(policyCommand ? { command: policyCommand } : {}),
        ...(policyNetwork ? { network: policyNetwork } : {}),
      })
      setDecision(response.value)
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const raiseViolation = async (): Promise<void> => {
    setBusy(true)
    try {
      await violation(order.run_id, order.step_path, violationReason)
      onChanged(order.run_id)
      onNotice('Violation recorded.')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const exceedBudget = async (): Promise<void> => {
    await runAction(
      'clara_complete',
      {
        run_id: order.run_id,
        step_path: order.step_path,
        work_token: order.work_token,
        result: parseMaybeJson(result) ?? 'budget test',
        usage: { turns: 999_999, tokens: 999_999_999, toolCalls: 999_999, violations: 999 },
      },
      'Completed with a deliberately exceeded budget.'
    )
  }

  const heartbeat = async (): Promise<void> => {
    try {
      await callTool('clara_heartbeat', {
        run_id: order.run_id,
        step_path: order.step_path,
        work_token: order.work_token,
      })
      onChanged(order.run_id)
      onNotice('Lease renewed.')
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const friendly = message ? friendlyError(message, 'start') : null

  return (
    <article className={`work-card ${primary ? 'work-card-primary' : ''}`}>
      <header className="work-head">
        <div>
          <div className="work-title">
            <StatusBadge tone="info">{order.kind}</StatusBadge>
            <Strong>{order.name}</Strong>
            <Text as="span" variant="inherit" tone="muted">
              run #{order.run_id}
            </Text>
            {primary ? <StatusBadge tone="success">current</StatusBadge> : null}
          </div>
          <Text as="div" variant="inherit" tone="muted">
            {order.step_path} · attempt {order.attempt}/{order.max_attempts} · {order.enforcement}
            {order.model ? ` · ${modelLabel(order.model, order.provider, order.adapter)}` : ''}
          </Text>
        </div>
        <div className="chips">
          <Text as="span" variant="inherit" className="chip">
            {record.heartbeats} beats
          </Text>
          {record.lastHeartbeatAt ? (
            <Text as="span" variant="inherit" className="chip">
              last {record.lastHeartbeatAt.slice(11, 19)}
            </Text>
          ) : null}
          {order.background ? (
            <Text as="span" variant="inherit" className="chip">
              background
            </Text>
          ) : null}
        </div>
      </header>

      <div className="work-grid">
        <div>
          <div className="row-between">
            <Heading level={4}>
              {isRouter ? 'Choose a route' : isScript ? 'Script' : 'Agent'}
            </Heading>
            <Text as="span" variant="inherit" tone="muted">
              {isScript
                ? (order.script?.command ?? '')
                : `budget ${String(order.budget?.turns ?? '?')} turns · ${String(
                    order.budget?.tokens ?? '?'
                  )} tokens`}
            </Text>
          </div>
          <CodeBlock className="contents" preClassName="prompt">
            {isScript ? (order.script?.command ?? '') : (order.prompt ?? '')}
          </CodeBlock>
          <SectionCard
            title="Inputs and artifacts"
            description={
              order.context.inputs.length ? `${order.context.inputs.length} declared` : 'none'
            }
            collapsible
          >
            <div className="step-panel-body">
              <InputList
                inputs={order.context.inputs}
                artifacts={order.context.artifacts}
                empty="This step declares no inputs."
              />
              <Heading level={4}>Root request</Heading>
              <CodeBlock className="contents" preClassName="prompt small">
                {order.context.prompt}
              </CodeBlock>
            </div>
          </SectionCard>
          {order.policy ? (
            <Disclosure className="context">
              <DisclosureSummary>
                <Text as="span" variant="inherit">
                  Policy and limits
                </Text>
              </DisclosureSummary>
              <JsonView value={{ policy: order.policy, limits: order.limits }} />
            </Disclosure>
          ) : null}
          <Text as="div" variant="inherit" tone="muted" className="work-hint">
            The lab holds this step for you. Keep auto-heartbeat on while you type; the lease is
            renewed every ten seconds.
          </Text>
        </div>

        <div>
          {isRouter ? (
            <>
              <Heading level={4}>Route</Heading>
              <div className="route-picker">
                <Label className="items-stretch font-normal leading-normal">
                  Choose the route the classifier would pick
                  <Select value={route || undefined} onValueChange={setRoute}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choose a route" />
                    </SelectTrigger>
                    <SelectContent>
                      {order.routes?.map((item) => (
                        <SelectItem key={item.when} value={item.when}>
                          {item.when} — {item.criteria ?? item.run}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Label>
              </div>
              <Button
                type="button"
                onClick={() => void chooseRoute()}
                disabled={busy}
                variant="default"
              >
                {autoRun ? 'Choose route and continue' : 'Choose route'}
              </Button>
            </>
          ) : (
            <>
              <Heading level={4}>Your result</Heading>
              <Textarea
                value={result}
                onChange={(event) => setResult(event.target.value)}
                placeholder="Type the result the AI would return. Plain text or JSON."
                rows={6}
              />
              <Button
                type="button"
                onClick={() => void complete()}
                disabled={busy}
                variant="default"
              >
                {autoRun ? 'Complete and continue' : 'Complete step'}
              </Button>
              <Text as="div" variant="inherit" tone="muted" className="work-hint">
                The result is stored as the step output and shown in the Steps tree.
              </Text>
            </>
          )}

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

          <Disclosure className="advanced">
            <DisclosureSummary>
              <Text as="span" variant="inherit" tone="muted">
                Usage and advanced actions
              </Text>
            </DisclosureSummary>

            <Button
              type="button"
              variant="link"
              className="h-auto p-0"
              onClick={() => setShowUsage((value) => !value)}
            >
              {showUsage ? 'Hide usage fields' : 'Report usage (optional)'}
            </Button>
            {showUsage ? (
              <div className="usage-row">
                <Label className="items-stretch font-normal leading-normal">
                  turns
                  <Input
                    value={turns}
                    onChange={(event) => setTurns(event.target.value)}
                    inputMode="numeric"
                  />
                </Label>
                <Label className="items-stretch font-normal leading-normal">
                  tokens
                  <Input
                    value={tokens}
                    onChange={(event) => setTokens(event.target.value)}
                    inputMode="numeric"
                  />
                </Label>
                <Label className="items-stretch font-normal leading-normal">
                  tools
                  <Input
                    value={toolCalls}
                    onChange={(event) => setToolCalls(event.target.value)}
                    inputMode="numeric"
                  />
                </Label>
                <Label className="items-stretch font-normal leading-normal">
                  violations
                  <Input
                    value={violations}
                    onChange={(event) => setViolations(event.target.value)}
                    inputMode="numeric"
                  />
                </Label>
              </div>
            ) : null}

            <Heading level={4}>Failure</Heading>
            <Label className="full items-stretch font-normal leading-normal">
              Failure error
              <Input
                value={error}
                onChange={(event) => setError(event.target.value)}
                placeholder="why the step failed"
              />
            </Label>
            <div className="actions">
              <Button
                type="button"
                onClick={() => void fail()}
                disabled={busy}
                variant="destructive"
              >
                Fail step
              </Button>
              <Button
                type="button"
                onClick={() => void exceedBudget()}
                disabled={busy}
                variant="outline"
              >
                Exceed budget and complete
              </Button>
            </div>

            <Heading level={4}>Policy</Heading>
            <div className="grid two">
              <Label className="flex-col items-stretch gap-1 font-normal leading-normal">
                action
                <Input
                  value={policyAction}
                  onChange={(event) => setPolicyAction(event.target.value)}
                />
              </Label>
              <Label className="flex-col items-stretch gap-1 font-normal leading-normal">
                tool
                <Input value={policyTool} onChange={(event) => setPolicyTool(event.target.value)} />
              </Label>
              <Label className="flex-col items-stretch gap-1 font-normal leading-normal">
                resources
                <Input
                  value={policyResources}
                  onChange={(event) => setPolicyResources(event.target.value)}
                />
              </Label>
              <Label className="flex-col items-stretch gap-1 font-normal leading-normal">
                command
                <Input
                  value={policyCommand}
                  onChange={(event) => setPolicyCommand(event.target.value)}
                />
              </Label>
              <Label className="flex-col items-stretch gap-1 font-normal leading-normal">
                network
                <Input
                  value={policyNetwork}
                  onChange={(event) => setPolicyNetwork(event.target.value)}
                />
              </Label>
            </div>
            <div className="actions">
              <Button type="button" onClick={() => void check()} disabled={busy} variant="outline">
                Check policy
              </Button>
              <Button type="button" onClick={() => void heartbeat()} variant="outline">
                Renew lease
              </Button>
            </div>
            {decision ? <JsonView value={decision} /> : null}

            <Heading level={4}>Violation</Heading>
            <Label className="full items-stretch font-normal leading-normal">
              Violation reason
              <Input
                value={violationReason}
                onChange={(event) => setViolationReason(event.target.value)}
              />
            </Label>
            <Button
              type="button"
              onClick={() => void raiseViolation()}
              disabled={busy}
              variant="outline"
            >
              Record violation
            </Button>

            <Heading level={4}>Spawn workers</Heading>
            <div className="row">
              <Label className="flex-col items-stretch gap-1 font-normal leading-normal">
                Count
                <Input
                  value={spawnCount}
                  onChange={(event) => setSpawnCount(event.target.value)}
                  inputMode="numeric"
                />
              </Label>
              <Label className="grow flex-col items-stretch gap-1 font-normal leading-normal">
                Prompt
                <Input
                  value={spawnPrompt}
                  onChange={(event) => setSpawnPrompt(event.target.value)}
                />
              </Label>
              <Button type="button" onClick={() => void spawn()} disabled={busy} variant="outline">
                Spawn
              </Button>
            </div>
          </Disclosure>
        </div>
      </div>
    </article>
  )
}
