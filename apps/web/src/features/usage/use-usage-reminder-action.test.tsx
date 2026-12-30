import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraPlanUsage,
  ClaraPlanUsageWindow,
  ClaraThread,
  ClaraUsageReminder,
} from '@clara/api-contract'
import type { NotificationPermissionState } from '@/features/notifications/notifier'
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
  push: {
    enabled: true,
    available: true,
    busy: false,
    error: null as string | null,
    reason: null as string | null,
    count: null as number | null,
    enable: vi.fn(),
  },
  permission: 'granted' as NotificationPermissionState,
}))

vi.mock('@/features/usage/use-usage-reminders', () => ({
  useUsageReminders: () => mocks.reminders,
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraPush: () => mocks.push,
}))

vi.mock('@/features/notifications/use-notification-permission', () => ({
  useNotificationPermission: () => ({ permission: mocks.permission, setPermission: vi.fn() }),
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
  mocks.push.enabled = true
  mocks.push.available = true
  mocks.push.busy = false
  mocks.push.error = null
  mocks.push.reason = null
  mocks.push.count = null
  mocks.push.enable.mockReset().mockResolvedValue(undefined)
  mocks.permission = 'granted'
})

describe('useUsageReminderAction', () => {
  it('creates a reminder for the limit identity when push is already enabled', () => {
    read().notify()

    expect(mocks.reminders.create).toHaveBeenCalledExactlyOnceWith({
      providerID: 'anthropic',
      plan: 'Claude Max',
      windowID: 'seven_day',
    })
    expect(mocks.push.enable).not.toHaveBeenCalled()
  })

  it('uses the browser push flow first when no target has notifications enabled', () => {
    mocks.push.enabled = false
    read().notify()

    expect(mocks.push.enable).toHaveBeenCalledOnce()
    expect(mocks.reminders.create).not.toHaveBeenCalled()
  })

  it('cancels the matching hub reminder', () => {
    mocks.reminders.reminders = [REMINDER]
    read().cancel()

    expect(mocks.reminders.cancel).toHaveBeenCalledExactlyOnceWith(REMINDER.id)
  })

  it('does not create a reminder offline before the hub can notify a target', () => {
    mocks.push.enabled = false
    mocks.push.available = false
    mocks.push.reason = 'The Clara home server does not support push notifications yet.'
    read().notify()

    expect(mocks.reminders.create).not.toHaveBeenCalled()
    expect(mocks.push.enable).not.toHaveBeenCalled()
  })
})
