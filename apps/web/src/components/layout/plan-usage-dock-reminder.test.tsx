import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPlanUsage, ClaraThread } from '@clara/api-contract'
import { PlanUsageDock } from '@/components/layout/plan-usage-dock'

const usage = vi.hoisted(() => ({ current: undefined as ClaraPlanUsage | undefined }))

vi.mock('@/features/usage/use-plan-usage', () => ({
  usePlanUsage: () => usage.current,
}))

vi.mock('@/features/usage/usage-reminder-action', () => ({
  UsageReminderAction: ({ window }: { window: { id: string } }) => (
    <button type="button" data-reminder-window={window.id}>
      Notify me when it resets
    </button>
  ),
}))

vi.mock('@/components/layout/thread-info-parts', () => ({
  InfoHeading: () => null,
  UsageBar: () => null,
  InfoSection: ({
    label,
    facts,
    action,
    children,
  }: {
    label: string
    facts: Array<{ label: string; value: string }>
    action?: React.ReactNode
    children: React.ReactNode
  }) => (
    <div data-details={label}>
      {children}
      {facts.map((fact) => (
        <span key={fact.label}>
          {fact.label}: {fact.value}
        </span>
      ))}
      {action}
    </div>
  ),
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'h1',
  location: { directory: '/work/repo' },
  model: { id: 'opus', providerID: 'anthropic' },
} as ClaraThread

function render() {
  return renderToStaticMarkup(<PlanUsageDock thread={THREAD} />)
}

beforeEach(() => {
  usage.current = {
    providerID: 'anthropic',
    plan: 'Claude Max',
    windows: [
      { id: 'five_hour', label: '5-hour limit', usedPercent: 37.8 },
      { id: 'seven_day', label: 'Weekly limit', usedPercent: 100, limited: true, resetsAt: 1 },
    ],
  }
})

describe('PlanUsageDock reminder affordance', () => {
  it('adds the notify control below the reset time of an exhausted limit', () => {
    const html = render()

    expect(html).toMatch(
      /data-details="Weekly limit details"[\s\S]*Resets:[\s\S]*data-reminder-window="seven_day"/
    )
    expect(html).not.toContain('data-reminder-window="five_hour"')
  })

  it('does not offer a reminder without a reset time or before the limit is reached', () => {
    usage.current = {
      providerID: 'anthropic',
      plan: 'Claude Max',
      windows: [
        { id: 'no_reset', label: 'No reset', usedPercent: 100, limited: true },
        { id: 'not_limited', label: 'Not limited', usedPercent: 80, resetsAt: 1, limited: false },
      ],
    }

    const html = render()

    expect(html).not.toContain('data-reminder-window')
  })
})
