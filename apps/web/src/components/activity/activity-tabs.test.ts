import { describe, expect, it } from 'vitest'
import { ACTIVITY_TABS, activityTabForPath } from './activity-tabs'

describe('activity tabs', () => {
  it('opens bare Activity on Cases and keeps /activity/threads raw', () => {
    expect(activityTabForPath('/activity')).toBe('cases')
    expect(activityTabForPath('/activity/')).toBe('cases')
    expect(activityTabForPath('/activity/cases')).toBe('cases')
    expect(activityTabForPath('/activity/cases/case-1')).toBe('cases')
    expect(activityTabForPath('/activity/threads')).toBe('threads')
  })

  it('lists Cases first and points the Threads tab at its own route', () => {
    expect(ACTIVITY_TABS.map((tab) => tab.value)).toEqual(['cases', 'threads'])
    expect(ACTIVITY_TABS.find((tab) => tab.value === 'cases')?.to).toBe('/activity/cases')
    expect(ACTIVITY_TABS.find((tab) => tab.value === 'threads')?.to).toBe('/activity/threads')
  })
})
