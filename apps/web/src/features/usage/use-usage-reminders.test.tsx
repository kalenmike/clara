import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPlanUsage, ClaraThread, ClaraUsageReminder } from '@clara/api-contract'
import {
  loadUsageReminders,
  useUsageReminders,
  type CreateUsageReminderInput,
} from './use-usage-reminders'
import { usageRemindersKey } from './usage-reminders'

const mocks = vi.hoisted(() => ({
  client: {
    usage: {
      listReminders: vi.fn(),
      createReminder: vi.fn(),
      cancelReminder: vi.fn(),
    },
  },
  toast: { error: vi.fn() },
}))

vi.mock('@clara/sdk-react', () => ({
  useClaraConnection: () => ({ client: mocks.client }),
}))

vi.mock('@clara/ui/components/sonner', () => ({
  toast: mocks.toast,
}))

const THREAD = {
  id: 'thread-1',
  harnessID: 'h1',
  location: { directory: '/work/repo' },
} as ClaraThread

const USAGE: ClaraPlanUsage = {
  providerID: 'anthropic',
  plan: 'Claude Max',
  windows: [
    { id: 'seven_day', label: 'Weekly limit', usedPercent: 100, limited: true, resetsAt: 1 },
  ],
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

const INPUT: CreateUsageReminderInput = {
  providerID: 'anthropic',
  plan: 'Claude Max',
  windowID: 'seven_day',
}

function read(queryClient: QueryClient) {
  let result: ReturnType<typeof useUsageReminders> | undefined
  function Probe() {
    result = useUsageReminders(THREAD, USAGE)
    return null
  }
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>
  )
  if (!result) throw new Error('useUsageReminders did not render')
  return result
}

function loadedClient(reminders: ClaraUsageReminder[] = [REMINDER]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  queryClient.setQueryData(usageRemindersKey('h1'), reminders)
  return queryClient
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.client.usage.listReminders.mockResolvedValue({ reminders: [REMINDER] })
  mocks.client.usage.createReminder.mockResolvedValue({ reminder: REMINDER })
  mocks.client.usage.cancelReminder.mockResolvedValue({ ok: true })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useUsageReminders', () => {
  it('reads the open reminders from the hub and exposes the loaded state', () => {
    const result = read(loadedClient())

    expect(result.reminders).toEqual([REMINDER])
    expect(result.loading).toBe(false)
  })

  it('loads reminders for one harness with cancellation support', async () => {
    const controller = new AbortController()
    await expect(loadUsageReminders(mocks.client, 'h1', controller.signal)).resolves.toEqual([
      REMINDER,
    ])
    expect(mocks.client.usage.listReminders).toHaveBeenCalledWith(
      { harnessID: 'h1' },
      { signal: controller.signal }
    )
  })

  it('creates a reminder for the hub to verify and stores the returned state', async () => {
    const queryClient = loadedClient([])
    const created = { ...REMINDER, id: 'reminder-2' }
    mocks.client.usage.createReminder.mockResolvedValue({ reminder: created })

    read(queryClient).create(INPUT)

    await vi.waitFor(() => {
      expect(mocks.client.usage.createReminder).toHaveBeenCalledWith({
        harnessID: 'h1',
        directory: '/work/repo',
        providerID: 'anthropic',
        plan: 'Claude Max',
        windowID: 'seven_day',
      })
    })
    await vi.waitFor(() => {
      expect(queryClient.getQueryData(usageRemindersKey('h1'))).toEqual([created])
    })
  })

  it('reports why the hub refused a reminder', async () => {
    mocks.client.usage.createReminder.mockRejectedValue(
      new Error('This limit is not currently reached. Refresh usage and try again.')
    )

    read(loadedClient([])).create(INPUT)

    await vi.waitFor(() => {
      expect(mocks.toast.error).toHaveBeenCalledWith('Could not set the usage reminder', {
        description: 'This limit is not currently reached. Refresh usage and try again.',
      })
    })
  })

  it('cancels a reminder through the hub and removes it from the cache', async () => {
    const queryClient = loadedClient()

    read(queryClient).cancel(REMINDER.id)

    await vi.waitFor(() => {
      expect(mocks.client.usage.cancelReminder).toHaveBeenCalledWith(REMINDER.id)
    })
    await vi.waitFor(() => {
      expect(queryClient.getQueryData(usageRemindersKey('h1'))).toEqual([])
    })
  })

  it('reports a cancel failure', async () => {
    mocks.client.usage.cancelReminder.mockRejectedValue(
      new Error('That usage reminder no longer exists')
    )

    read(loadedClient()).cancel(REMINDER.id)

    await vi.waitFor(() => {
      expect(mocks.toast.error).toHaveBeenCalledWith('Could not cancel the usage reminder', {
        description: 'That usage reminder no longer exists',
      })
    })
  })
})
