import { describe, expect, it } from 'vitest'
import { isChatPath, isThreadPath } from '@/lib/routes'
import { SIDEBAR_NAV_ITEMS, isSidebarNavItemActive, visibleSidebarNavItems } from './sidebar-nav'

const activeLabels = (pathname: string) =>
  SIDEBAR_NAV_ITEMS.filter((item) => isSidebarNavItemActive(item, pathname)).map(
    (item) => item.label
  )

describe('sidebar navigation', () => {
  it('marks Cases, Panel, and Settings for their sections', () => {
    expect(activeLabels('/activity')).toEqual(['Cases'])
    expect(activeLabels('/activity/cases')).toEqual(['Cases'])
    expect(activeLabels('/activity/threads')).toEqual(['Cases'])
    expect(activeLabels('/hub')).toEqual(['Panel'])
    expect(activeLabels('/hub/harness')).toEqual(['Panel'])
    expect(activeLabels('/settings')).toEqual(['Settings'])
    expect(activeLabels('/settings/appearance')).toEqual(['Settings'])
  })

  it('sends the Cases link to the Cases view', () => {
    const item = SIDEBAR_NAV_ITEMS.find((entry) => entry.key === 'cases')
    expect(item?.to).toBe('/activity/cases')
    expect(item?.label).toBe('Cases')
  })

  it('marks Running and its nested route as a sidebar section', () => {
    expect(activeLabels('/running')).toEqual(['Running'])
    expect(activeLabels('/running/now')).toEqual(['Running'])
    expect(SIDEBAR_NAV_ITEMS.find((item) => item.key === 'running')?.to).toBe('/running')
  })

  it('has no separate History destination in the footer', () => {
    expect(SIDEBAR_NAV_ITEMS.some((item) => item.key === 'history')).toBe(false)
    expect(activeLabels('/history')).toEqual([])
  })

  it('keeps nested settings project routes in Settings', () => {
    expect(activeLabels('/settings/projects/abc')).toEqual(['Settings'])
    expect(activeLabels('/settings/projects/abc/edit')).toEqual(['Settings'])
  })

  it('shows Lab only on desktop while the engine is reachable', () => {
    expect(activeLabels('/lab')).toEqual(['Lab'])
    expect(visibleSidebarNavItems(true, true).map((item) => item.label)).toContain('Lab')
    expect(visibleSidebarNavItems(true, false).map((item) => item.label)).not.toContain('Lab')
    expect(visibleSidebarNavItems(false, true).map((item) => item.label)).not.toContain('Lab')
    expect(visibleSidebarNavItems(false, false).map((item) => item.label)).not.toContain('Lab')
  })

  it('produces no active footer item for chat paths', () => {
    for (const pathname of ['/', '/s/project-1', '/s/project-1/t/thread-1']) {
      expect(activeLabels(pathname)).toEqual([])
    }
  })

  it('does not treat a prefix of another route as a section', () => {
    expect(activeLabels('/activity-ish')).toEqual([])
    expect(activeLabels('/settingsx')).toEqual([])
  })
})

describe('isChatPath', () => {
  it('matches chat home and thread routes', () => {
    expect(isChatPath('/')).toBe(true)
    expect(isChatPath('/s/project-1')).toBe(true)
    expect(isChatPath('/s/project-1/')).toBe(true)
    expect(isChatPath('/s/project-1/t/thread-1')).toBe(true)
    expect(isChatPath('/s/project-1/t/thread-1/')).toBe(true)
  })

  it('does not match other surfaces', () => {
    expect(isChatPath('/settings')).toBe(false)
    expect(isChatPath('/activity')).toBe(false)
    expect(isChatPath('/settings/projects/abc')).toBe(false)
  })
})

describe('isThreadPath', () => {
  it('matches thread routes with their composer dock', () => {
    expect(isThreadPath('/s/project-1/t/thread-1')).toBe(true)
    expect(isThreadPath('/s/project-1/t/thread-1/')).toBe(true)
  })

  it('does not match chat screens without a composer', () => {
    expect(isThreadPath('/')).toBe(false)
    expect(isThreadPath('/s/project-1')).toBe(false)
    expect(isThreadPath('/s/project-1/')).toBe(false)
    expect(isThreadPath('/settings')).toBe(false)
  })
})
