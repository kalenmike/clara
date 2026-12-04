import { describe, expect, it } from 'vitest'
import { isChatPath, isSessionPath } from '@/lib/routes'
import { SIDEBAR_NAV_ITEMS, isSidebarNavItemActive, visibleSidebarNavItems } from './sidebar-nav'

const activeLabels = (pathname: string) =>
  SIDEBAR_NAV_ITEMS.filter((item) => isSidebarNavItemActive(item, pathname)).map(
    (item) => item.label
  )

describe('sidebar navigation', () => {
  it('marks Activity, Panel, and Settings for their sections', () => {
    expect(activeLabels('/activity')).toEqual(['Activity'])
    expect(activeLabels('/activity/session-1')).toEqual(['Activity'])
    expect(activeLabels('/hub')).toEqual(['Panel'])
    expect(activeLabels('/hub/harness')).toEqual(['Panel'])
    expect(activeLabels('/settings')).toEqual(['Settings'])
    expect(activeLabels('/settings/appearance')).toEqual(['Settings'])
  })

  it('keeps nested settings project routes in Settings', () => {
    expect(activeLabels('/settings/projects/abc')).toEqual(['Settings'])
    expect(activeLabels('/settings/projects/abc/edit')).toEqual(['Settings'])
  })

  it('marks Lab only where the surface exists', () => {
    expect(activeLabels('/lab')).toEqual(['Lab'])
    expect(visibleSidebarNavItems(true).map((item) => item.label)).toContain('Lab')
    expect(visibleSidebarNavItems(false).map((item) => item.label)).not.toContain('Lab')
  })

  it('produces no active footer item for chat paths', () => {
    for (const pathname of ['/', '/s/project-1', '/s/project-1/s/session-1']) {
      expect(activeLabels(pathname)).toEqual([])
    }
  })

  it('does not treat a prefix of another route as a section', () => {
    expect(activeLabels('/activity-ish')).toEqual([])
    expect(activeLabels('/settingsx')).toEqual([])
  })
})

describe('isChatPath', () => {
  it('matches chat home and session routes', () => {
    expect(isChatPath('/')).toBe(true)
    expect(isChatPath('/s/project-1')).toBe(true)
    expect(isChatPath('/s/project-1/')).toBe(true)
    expect(isChatPath('/s/project-1/s/session-1')).toBe(true)
    expect(isChatPath('/s/project-1/s/session-1/')).toBe(true)
  })

  it('does not match other surfaces', () => {
    expect(isChatPath('/settings')).toBe(false)
    expect(isChatPath('/activity')).toBe(false)
    expect(isChatPath('/settings/projects/abc')).toBe(false)
  })
})

describe('isSessionPath', () => {
  it('matches session routes with their composer dock', () => {
    expect(isSessionPath('/s/project-1/s/session-1')).toBe(true)
    expect(isSessionPath('/s/project-1/s/session-1/')).toBe(true)
  })

  it('does not match chat screens without a composer', () => {
    expect(isSessionPath('/')).toBe(false)
    expect(isSessionPath('/s/project-1')).toBe(false)
    expect(isSessionPath('/s/project-1/')).toBe(false)
    expect(isSessionPath('/settings')).toBe(false)
  })
})
