import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraPlanUsage,
  ClaraPlanUsageWindow,
  ClaraThread,
  ClaraUsageReminder,
} from '@clara/api-contract'
import { UsageReminderAction } from './usage-reminder-action'

const mocks = vi.hoisted(() => ({
  reminders: {
    reminders: [] as ClaraUsageReminder[],
    loading: false,
    create: vi.fn(),
    creating: false,
    cancel: vi.fn(),
    cancelling: false,
  },
}))

vi.mock('@/features/usage/use-usage-reminders', () => ({
  useUsageReminders: () => mocks.reminders,
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'h1',
  location: { directory: '/work/repo' },
} as ClaraThread

const WINDOW: ClaraPlanUsageWindow = {
  id: 'seven_day',
  label: 'Weekly limit',
  usedPercent: 100,
  limited: true,
  resetsAt: 1,
}

const USAGE: ClaraPlanUsage = {
  providerID: 'anthropic',
  plan: 'Claude Max',
  windows: [WINDOW],
}

const REMINDER: ClaraUsageReminder = {
  id: 'reminder-1',
  harnessID: 'h1',
  providerID: 'anthropic',
  plan: 'Claude Max',
  windowID: 'seven_day',
  windowLabel: 'Weekly limit',
  resetsAt: 1,
  createdAt: 10,
}

const render = () =>
  renderToStaticMarkup(<UsageReminderAction thread={THREAD} usage={USAGE} window={WINDOW} />)

beforeEach(() => {
  mocks.reminders.reminders = []
  mocks.reminders.loading = false
  mocks.reminders.create.mockReset()
  mocks.reminders.creating = false
  mocks.reminders.cancel.mockReset()
  mocks.reminders.cancelling = false
})

describe('UsageReminderAction', () => {
  it('offers to notify when an exhausted limit resets', () => {
    const html = render()

    expect(html).toContain('Notify me when it resets')
    expect(html).toContain('<button')
    expect(html).not.toMatch(/<button[^>]*\sdisabled(?:="")?[\s>]/)
    expect(html).not.toContain('Reminder pending')
    expect(html).not.toContain('>Cancel<')
  })

  it('shows a hub reminder as pending with a cancel action', () => {
    mocks.reminders.reminders = [REMINDER]
    const html = render()

    expect(html).toContain('Reminder pending')
    expect(html).toContain('>Cancel<')
    expect(html).not.toContain('Notify me when it resets')
  })

  it('ignores reminders for a different limit', () => {
    mocks.reminders.reminders = [{ ...REMINDER, windowID: 'five_hour' }]
    const html = render()

    expect(html).toContain('Notify me when it resets')
    expect(html).not.toContain('Reminder pending')
  })

  it('waits for the hub reminder read before allowing a duplicate request', () => {
    mocks.reminders.loading = true
    const html = render()

    expect(html).toContain('Notify me when it resets')
    expect(html).toMatch(/<button[^>]*disabled/)
  })

  it('shows reminder creation progress without a push-enable message', () => {
    mocks.reminders.creating = true
    const html = render()

    expect(html).toContain('Setting reminder…')
    expect(html).not.toContain('Enabling notifications…')
    expect(html).toContain('animate-spin')
    expect(html).toMatch(/<button[^>]*disabled/)
  })

  it('shows cancelling progress on a pending reminder', () => {
    mocks.reminders.reminders = [REMINDER]
    mocks.reminders.cancelling = true
    const html = render()

    expect(html).toContain('Cancelling…')
    expect(html).toContain('animate-spin')
    expect(html).toMatch(/<button[^>]*disabled/)
  })
})
