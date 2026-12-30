import type { StepSummary } from '../types'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { ago, formatTokens, statusTone } from '../lib/format'

export function RunTree({
  steps,
  selected,
  onSelect,
}: {
  steps: StepSummary[]
  selected?: string
  onSelect: (step: StepSummary) => void
}) {
  if (!steps.length) return <EmptyState>No steps yet.</EmptyState>
  return (
    <div className="run-tree">
      {steps.map((step) => {
        const depth = step.path.split('/').length - 1
        return (
          <Button
            key={step.path}
            type="button"
            variant="ghost"
            size="sm"
            className={`run-row ${selected === step.path ? 'selected' : ''}`}
            style={{ paddingLeft: `${(depth * 16 + 4) / 16}rem` }}
            onClick={() => onSelect(step)}
          >
            <StatusBadge tone={statusTone(step.status)}>{step.status}</StatusBadge>
            <Text as="span" variant="inherit" weight="medium" className="run-name">
              {step.name}
            </Text>
            {step.error ? <StatusBadge tone="danger">error</StatusBadge> : null}
            <Text as="span" variant="inherit" tone="muted" className="run-type">
              {step.type}
            </Text>
            <Text as="span" variant="inherit" tone="muted" className="run-attempt">
              {step.attempt}/{step.max_attempts}
            </Text>
            {step.status === 'running' ? (
              <span className="muted">beat {ago(step.heartbeat_at)}</span>
            ) : null}
            {step.turns || step.tokens || step.tool_calls || step.violations ? (
              <span className="muted">
                {step.turns}t · {formatTokens(step.tokens)} tokens · {step.tool_calls} calls
                {step.violations ? ` · ${step.violations} violations` : ''}
              </span>
            ) : null}
          </Button>
        )
      })}
    </div>
  )
}
