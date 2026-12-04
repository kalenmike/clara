import type { StepSummary } from '../types'

export type RunNodeTone = 'running' | 'failed' | 'done' | 'skipped' | 'waiting' | 'idle'

const LEAF_TYPES = new Set(['agent', 'router', 'script'])
const RUNNING_STATUSES = new Set(['running', 'ready', 'waiting_children', 'recovering'])
const FAILED_STATUSES = new Set(['failed', 'cancelled'])
const DONE_STATUSES = new Set(['done', 'skipped'])

export function nodeStatusTone(status: string | undefined): RunNodeTone {
  switch (status) {
    case 'running':
    case 'waiting_children':
    case 'recovering':
      return 'running'
    case 'failed':
    case 'cancelled':
      return 'failed'
    case 'done':
      return 'done'
    case 'skipped':
      return 'skipped'
    case 'ready':
    case 'waiting':
    case 'pending':
      return 'waiting'
    default:
      return 'idle'
  }
}

/**
 * Path of the step a run is focused on. Running work wins, then steps that are
 * ready or waiting, then the first leaf step, and finally any step at all.
 */
export function currentStepPath(steps: StepSummary[]): string | undefined {
  return (
    steps.find((step) => step.status === 'running')?.path ??
    steps.find((step) => step.status === 'ready')?.path ??
    steps.find((step) => step.status === 'waiting')?.path ??
    steps.find((step) => LEAF_TYPES.has(step.type))?.path ??
    steps[0]?.path
  )
}

/**
 * Progress over leaf steps only; containers carry their children's progress.
 */
export function statusCounts(steps: StepSummary[]): {
  running: number
  failed: number
  done: number
} {
  const counts = { running: 0, failed: 0, done: 0 }
  for (const step of steps) {
    if (!LEAF_TYPES.has(step.type)) continue
    if (RUNNING_STATUSES.has(step.status)) counts.running += 1
    else if (FAILED_STATUSES.has(step.status)) counts.failed += 1
    else if (DONE_STATUSES.has(step.status)) counts.done += 1
  }
  return counts
}
