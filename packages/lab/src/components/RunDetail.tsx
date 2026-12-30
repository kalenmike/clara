import { useState } from 'react'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { Notice } from '@clara/ui/patterns/notice'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { CodeBlock, Heading, InlineCode, Strong, Text } from '@clara/ui/components/typography'
import type { OrcEvent, StepDetail } from '../types'
import { clock, formatTokens, modelLabel, parseMaybeJson, short, statusTone } from '../lib/format'
import { InputList } from './Inputs'
import { CopyButton, JsonView } from './Json'
import { Markdown } from './Markdown'
import { FormatToggle, StepResult } from './StepResult'

type PromptFormat = 'md' | 'raw'

export function RunStepDetail({ step }: { step?: StepDetail }) {
  const [promptFormat, setPromptFormat] = useState<PromptFormat>('md')

  if (!step) return <EmptyState>Select a step in the tree.</EmptyState>

  const prompt = step.prompt ?? ''

  return (
    <div className="step-detail">
      <div className="row-between">
        <div className="work-title">
          <StatusBadge tone={statusTone(step.status)}>{step.status}</StatusBadge>
          <Strong>{step.name}</Strong>
          <Text as="span" variant="inherit" tone="muted">
            {step.path}
          </Text>
        </div>
        <Text as="span" variant="inherit" tone="muted">
          attempt {step.attempt}/{step.max_attempts}
        </Text>
      </div>

      <div className="grid three">
        <KeyValue label="Type">{step.type}</KeyValue>
        <KeyValue label="Model">{modelLabel(step.model, step.provider)}</KeyValue>
        <KeyValue label="Lease owner">{step.lease_owner ?? '—'}</KeyValue>
        <KeyValue label="Heartbeat">{step.heartbeat_at ? clock(step.heartbeat_at) : '—'}</KeyValue>
        <KeyValue label="Lease expires">
          {step.lease_expires_at ? clock(step.lease_expires_at) : '—'}
        </KeyValue>
        <KeyValue label="Usage">
          {`${step.turns} turns · ${formatTokens(step.tokens)} tokens · ${step.tool_calls} tools · ${step.violations} violations`}
        </KeyValue>
      </div>

      {step.error ? <Notice tone="danger">{step.error}</Notice> : null}

      <SectionCard
        title="Prompt"
        control={
          <FormatToggle
            label="Prompt format"
            value={promptFormat}
            options={[
              { value: 'md', label: 'MD' },
              { value: 'raw', label: 'RAW' },
            ]}
            onChange={setPromptFormat}
          />
        }
        collapsible
      >
        <div className="step-panel-body">
          {prompt ? (
            promptFormat === 'md' ? (
              <Markdown breaks>{prompt}</Markdown>
            ) : (
              <CodeBlock className="contents" preClassName="prompt">
                {prompt}
              </CodeBlock>
            )
          ) : (
            <Text as="div" variant="inherit" tone="muted">
              (no prompt)
            </Text>
          )}
        </div>
      </SectionCard>

      <SectionCard title="Result" collapsible>
        <div className="step-panel-body">
          <StepResult result={step.result} />
        </div>
      </SectionCard>

      <SectionCard
        title="Inputs"
        description={step.inputs.length ? `${step.inputs.length} declared` : 'none'}
        collapsible
      >
        <div className="step-panel-body">
          <InputList
            inputs={step.inputs}
            artifacts={step.artifacts}
            empty="No inputs are declared for this step."
          />
        </div>
      </SectionCard>

      <SectionCard title="Policy, limits, and raw step" collapsible>
        <div className="step-panel-body">
          <Heading level={4}>Policy</Heading>
          <JsonView value={parseMaybeJson(step.policy ?? '')} empty="No policy recorded." />
          <Heading level={4}>Limits</Heading>
          <JsonView value={parseMaybeJson(step.limits ?? '')} empty="No limits recorded." />
          <div className="row-between">
            <Heading level={4}>Raw step</Heading>
            <CopyButton value={step} label="Copy JSON" />
          </div>
          <JsonView value={step} />
        </div>
      </SectionCard>
    </div>
  )
}

export function RunEvents({ events }: { events: OrcEvent[] }) {
  if (!events.length) return <EmptyState>No events for this run yet.</EmptyState>
  return (
    <div className="event-list">
      {events
        .slice(-150)
        .reverse()
        .map((event) => (
          <Disclosure key={event.id} className="event-row">
            <DisclosureSummary>
              <Text as="span" variant="inherit" font="mono" className="event-time">
                {clock(event.created_at)}
              </Text>
              <InlineCode>{event.type}</InlineCode>
              <Text as="span" variant="inherit" tone="muted">
                {short(event.payload)}
              </Text>
            </DisclosureSummary>
            <JsonView value={event.payload} />
          </Disclosure>
        ))}
    </div>
  )
}
