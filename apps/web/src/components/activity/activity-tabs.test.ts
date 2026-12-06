import { describe, expect, it } from 'vitest'
import { ACTIVITY_TABS, activityTabForPath } from './activity-tabs'

describe('activity tabs', () => {
  it('keeps bare Activity on Threads and every Cases route on Cases', () => {
    expect(activityTabForPath('/activity')).toBe('threads')
    expect(activityTabForPath('/activity/')).toBe('threads')
    expect(activityTabForPath('/activity/cases')).toBe('cases')
    expect(activityTabForPath('/activity/cases/case-1')).toBe('cases')
  })

  it('lists Cases first and Threads second', () => {
    expect(ACTIVITY_TABS.map((tab) => tab.value)).toEqual(['cases', 'threads'])
  })
})
