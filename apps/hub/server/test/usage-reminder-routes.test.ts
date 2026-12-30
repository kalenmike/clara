import { describe, expect, it, vi } from 'vitest'
import type { ClaraUsageReminder } from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import { UsageReminderError, type UsageReminderService } from '../src/usage/reminders.ts'

const TOKEN = 'secret'
const HARNESS = 'harness-a'
const reminder: ClaraUsageReminder = {
  id: 'reminder-1',
  harnessID: HARNESS,
  providerID: 'anthropic',
  plan: 'Max',
  windowID: 'weekly',
  windowLabel: 'Weekly limit',
  resetsAt: 10_000,
  createdAt: 5_000,
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${TOKEN}`)
  if (init.body) headers.set('content-type', 'application/json')
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function fixture(service: Partial<UsageReminderService>) {
  const harness = {
    connection: (id: string) =>
      id === HARNESS ? { harnessId: HARNESS, kind: 'claude', label: 'Ada laptop' } : undefined,
  } as unknown as HarnessManager
  const deps: ApiDependencies = {
    harness,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1,
    canAccess: () => true,
    sessionCount: () => 0,
    usageReminders: () => service as UsageReminderService,
    log: () => undefined,
  }
  return createApiApp(deps, { token: TOKEN })
}

describe('usage reminder routes', () => {
  it('lists open reminders for a paired adapter', async () => {
    const list = vi.fn(() => [reminder])
    const api = fixture({ list })
    const response = await api.fetch(request(`/v1/usage/reminders?harnessID=${HARNESS}`))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ reminders: [reminder] })
    expect(list).toHaveBeenCalledWith(HARNESS)
  })

  it('creates an idempotent reminder from the limit identity without a client reset time', async () => {
    const create = vi.fn(async () => reminder)
    const api = fixture({ create })
    const response = await api.fetch(
      request('/v1/usage/reminders', {
        method: 'PUT',
        body: JSON.stringify({
          harnessID: HARNESS,
          directory: '/repo',
          providerID: 'anthropic',
          plan: 'Max',
          windowID: 'weekly',
        }),
      })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ reminder })
    expect(create).toHaveBeenCalledWith({
      harnessID: HARNESS,
      directory: '/repo',
      providerID: 'anthropic',
      plan: 'Max',
      windowID: 'weekly',
    })
  })

  it('maps a limit that is not currently reached to a conflict', async () => {
    const api = fixture({
      create: async () => {
        throw new UsageReminderError(409, 'limit_not_reached', 'This limit is not reached')
      },
    })
    const response = await api.fetch(
      request('/v1/usage/reminders', {
        method: 'PUT',
        body: JSON.stringify({
          harnessID: HARNESS,
          providerID: 'anthropic',
          plan: 'Max',
          windowID: 'weekly',
        }),
      })
    )

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      error: { code: 'limit_not_reached', message: 'This limit is not reached' },
    })
  })

  it('cancels and reports unknown reminders', async () => {
    const cancel = vi.fn((id: string) => id === reminder.id)
    const api = fixture({ cancel })

    const cancelled = await api.fetch(
      request(`/v1/usage/reminders/${reminder.id}`, { method: 'DELETE' })
    )
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toEqual({ ok: true })

    const missing = await api.fetch(request('/v1/usage/reminders/missing', { method: 'DELETE' }))
    expect(missing.status).toBe(404)
    expect(cancel).toHaveBeenCalledTimes(2)
  })
})
