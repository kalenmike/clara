import { describe, expect, it } from 'vitest'
import { shouldCloseDrawerOnPathChange } from './mobile-drawer'

describe('shouldCloseDrawerOnPathChange', () => {
  it('keeps the drawer open when selecting another Space', () => {
    expect(shouldCloseDrawerOnPathChange('/s/space-a', '/s/space-b')).toBe(false)
    expect(shouldCloseDrawerOnPathChange('/s/space-a/t/thread-1', '/s/space-b')).toBe(false)
  })

  it('keeps the drawer open when returning to the active Space home', () => {
    expect(shouldCloseDrawerOnPathChange('/s/space-a/t/thread-1', '/s/space-a')).toBe(false)
    expect(shouldCloseDrawerOnPathChange('/', '/s/space-a')).toBe(false)
  })

  it('keeps the drawer state when the pathname does not change', () => {
    expect(shouldCloseDrawerOnPathChange('/s/space-a', '/s/space-a')).toBe(false)
  })

  it('closes the drawer for thread and other route changes', () => {
    expect(shouldCloseDrawerOnPathChange('/s/space-a', '/s/space-a/t/thread-1')).toBe(true)
    expect(shouldCloseDrawerOnPathChange('/s/space-a', '/s/space-b/t/thread-2')).toBe(true)
    expect(shouldCloseDrawerOnPathChange('/s/space-a', '/activity/cases')).toBe(true)
    expect(shouldCloseDrawerOnPathChange('/s/space-a', '/settings')).toBe(true)
    expect(shouldCloseDrawerOnPathChange('/settings', '/s/space-a')).toBe(true)
  })
})
