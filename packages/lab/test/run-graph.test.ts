import { describe, expect, it } from 'vitest'
import type { StepSummary } from '../src/types'
import { currentStepPath, nodeStatusTone, statusCounts } from '../src/lib/run-graph'

function step(
  path: string,
  type: string,
  status: string,
  overrides: Partial<StepSummary> = {}
): StepSummary {
  const name = path.split('/').pop() ?? path
  return {
    id: 1,
    run_id: 1,
    path,
    parent_path: null,
    name,
    type,
    status,
    attempt: 1,
    max_attempts: 1,
    model: null,
    provider: null,
    background: 0,
    result: null,
    error: null,
    recovery_cycles: 0,
    recovered: 0,
    recovered_by: null,
    heartbeat_at: null,
    started_at: null,
    finished_at: null,
    turns: 0,
    tokens: 0,
    tool_calls: 0,
    violations: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('run node tones', () => {
  it('maps active and container statuses to running', () => {
    expect(nodeStatusTone('running')).toBe('running')
    expect(nodeStatusTone('waiting_children')).toBe('running')
    expect(nodeStatusTone('recovering')).toBe('running')
  })

  it('maps terminal statuses', () => {
    expect(nodeStatusTone('failed')).toBe('failed')
    expect(nodeStatusTone('cancelled')).toBe('failed')
    expect(nodeStatusTone('done')).toBe('done')
    expect(nodeStatusTone('skipped')).toBe('skipped')
  })

  it('maps queued statuses to waiting', () => {
    expect(nodeStatusTone('ready')).toBe('waiting')
    expect(nodeStatusTone('waiting')).toBe('waiting')
    expect(nodeStatusTone('pending')).toBe('waiting')
  })

  it('treats unknown and absent statuses as idle', () => {
    expect(nodeStatusTone('queued')).toBe('idle')
    expect(nodeStatusTone('')).toBe('idle')
    expect(nodeStatusTone(undefined)).toBe('idle')
  })
})

describe('current step path', () => {
  it('prefers a running step', () => {
    const steps = [
      step('run/1-agent', 'agent', 'ready'),
      step('run/2-agent', 'agent', 'running'),
      step('run/3-agent', 'agent', 'waiting'),
    ]
    expect(currentStepPath(steps)).toBe('run/2-agent')
  })

  it('accepts a running container before a ready leaf', () => {
    const steps = [step('run', 'pipeline', 'running'), step('run/1-agent', 'agent', 'ready')]
    expect(currentStepPath(steps)).toBe('run')
  })

  it('falls back from ready to waiting', () => {
    const steps = [step('run/1-agent', 'agent', 'waiting'), step('run/2-agent', 'agent', 'ready')]
    expect(currentStepPath(steps)).toBe('run/2-agent')
    expect(currentStepPath(steps.filter((entry) => entry.status !== 'ready'))).toBe('run/1-agent')
  })

  it('prefers the first leaf step when nothing is active', () => {
    const steps = [
      step('run', 'pipeline', 'done'),
      step('run/1-router', 'router', 'done'),
      step('run/2-agent', 'agent', 'done'),
    ]
    expect(currentStepPath(steps)).toBe('run/1-router')
  })

  it('falls back to the first step and then undefined', () => {
    const steps = [step('run', 'pipeline', 'done')]
    expect(currentStepPath(steps)).toBe('run')
    expect(currentStepPath([])).toBeUndefined()
  })
})

describe('status counts', () => {
  it('counts only leaf steps', () => {
    const steps = [
      step('run', 'pipeline', 'running'),
      step('run/1-agent', 'agent', 'done'),
      step('run/2-router', 'router', 'skipped'),
      step('run/3-script', 'script', 'failed'),
      step('run/4-custom', 'custom', 'done'),
    ]
    expect(statusCounts(steps)).toEqual({ running: 0, failed: 1, done: 2 })
  })

  it('groups active, failed, and done statuses', () => {
    const steps = [
      step('run/1-agent', 'agent', 'running'),
      step('run/2-agent', 'agent', 'ready'),
      step('run/3-agent', 'agent', 'waiting_children'),
      step('run/4-agent', 'agent', 'recovering'),
      step('run/5-agent', 'agent', 'waiting'),
      step('run/6-agent', 'agent', 'pending'),
      step('run/7-agent', 'agent', 'cancelled'),
      step('run/8-agent', 'agent', 'failed'),
      step('run/9-agent', 'agent', 'done'),
      step('run/10-agent', 'agent', 'skipped'),
    ]
    expect(statusCounts(steps)).toEqual({ running: 4, failed: 2, done: 2 })
  })

  it('returns zero counts for an empty run', () => {
    expect(statusCounts([])).toEqual({ running: 0, failed: 0, done: 0 })
  })
})
