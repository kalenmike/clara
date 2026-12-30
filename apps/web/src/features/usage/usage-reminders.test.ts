import { describe, expect, it } from 'vitest'
import type { ClaraUsageReminder } from '@clara/api-contract'
import {
  findUsageReminder,
  removeUsageReminder,
  upsertUsageReminder,
  usageRemindersKey,
} from './usage-reminders'

const REMINDER: ClaraUsageReminder = {
  id: 'reminder-1',
  harnessID: 'h1',
  providerID: 'anthropic',
  plan: 'Claude Max',
  windowID: 'seven_day',
  windowLabel: 'Weekly limit',
  resetsAt: 100,
  createdAt: 10,
}

describe('usage reminder helpers', () => {
  it('keys reminders by harness so every window on one adapter shares a hub read', () => {
    expect(usageRemindersKey('h1')).toEqual(['usage-reminders', 'h1'])
    expect(usageRemindersKey(undefined)).toEqual(['usage-reminders', 'none'])
  })

  it('finds a reminder by the limit identity the hub owns', () => {
    expect(
      findUsageReminder([REMINDER], {
        providerID: 'anthropic',
        plan: 'Claude Max',
        windowID: 'seven_day',
      })
    ).toBe(REMINDER)
    expect(
      findUsageReminder([REMINDER], {
        providerID: 'anthropic',
        plan: 'Claude Max',
        windowID: 'five_hour',
      })
    ).toBeUndefined()
    expect(
      findUsageReminder([REMINDER], {
        providerID: 'openai',
        plan: 'Claude Max',
        windowID: 'seven_day',
      })
    ).toBeUndefined()
  })

  it('upserts a created or refreshed reminder without duplicating it', () => {
    expect(upsertUsageReminder(undefined, REMINDER)).toEqual([REMINDER])
    expect(upsertUsageReminder([], REMINDER)).toEqual([REMINDER])
    expect(upsertUsageReminder([REMINDER], { ...REMINDER, resetsAt: 200 })).toEqual([
      { ...REMINDER, resetsAt: 200 },
    ])
    expect(upsertUsageReminder([REMINDER], { ...REMINDER, id: 'reminder-2' })).toEqual([
      REMINDER,
      { ...REMINDER, id: 'reminder-2' },
    ])
  })

  it('removes only the cancelled reminder', () => {
    const other = { ...REMINDER, id: 'reminder-2', windowID: 'five_hour' }
    expect(removeUsageReminder([REMINDER, other], REMINDER.id)).toEqual([other])
    expect(removeUsageReminder(undefined, REMINDER.id)).toEqual([])
  })
})
