import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraPlanUsage,
  ClaraPlanUsageWindow,
  ClaraThread,
  ClaraUsageReminder,
} from '@clara/api-contract'
import { useUsageReminderAction } from './use-usage-reminder-action'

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

function read() {
  let result: ReturnType<typeof useUsageReminderAction> | undefined
  function Probe() {
    result = useUsageReminderAction(THREAD, USAGE, WINDOW)
    return null
  }
  renderToStaticMarkup(<Probe />)
  if (!result) throw new Error('useUsageReminderAction did not render')
  return result
}

beforeEach(() => {
  mocks.reminders.reminders = []
  mocks.reminders.loading = false
  mocks.reminders.create.mockReset()
  mocks.reminders.creating = false
  mocks.reminders.cancel.mockReset()
  mocks.reminders.cancelling = false
})

describe('useUsageReminderAction', () => {
  it('creates a reminder for the limit identity directly', () => {
    read().notify()

    expect(mocks.reminders.create).toHaveBeenCalledExactlyOnceWith({
      providerID: 'anthropic',
      plan: 'Claude Max',
      windowID: 'seven_day',
    })
  })

  it('cancels the matching hub reminder', () => {
    mocks.reminders.reminders = [REMINDER]
    read().cancel()

    expect(mocks.reminders.cancel).toHaveBeenCalledExactlyOnceWith(REMINDER.id)
  })

  it('does not cancel without a matching reminder', () => {
    read().cancel()

    expect(mocks.reminders.cancel).not.toHaveBeenCalled()
  })

  it('forwards loading, creating, and cancelling state', () => {
    mocks.reminders.loading = true
    expect(read().loading).toBe(true)
    mocks.reminders.loading = false

    mocks.reminders.creating = true
    expect(read().creating).toBe(true)
    mocks.reminders.creating = false

    mocks.reminders.cancelling = true
    expect(read().cancelling).toBe(true)
  })
})
