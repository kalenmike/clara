import { describe, expect, it } from 'vitest'
import { normalizePath, pathBasename, samePath } from './path'

describe('path helpers', () => {
  it('normalizes separators and trailing slashes', () => {
    expect(normalizePath('C:\\work\\clara\\')).toBe('C:/work/clara')
    expect(normalizePath('/work/clara//')).toBe('/work/clara')
  })

  it('reads the last path segment on either separator style', () => {
    expect(pathBasename('/work/clara-worktrees/sidebar-card')).toBe('sidebar-card')
    expect(pathBasename('C:\\work\\clara-worktrees\\sidebar-card\\')).toBe('sidebar-card')
    expect(pathBasename('/work/clara')).toBe('clara')
    expect(pathBasename('')).toBe('')
  })

  it('compares folders after normalizing', () => {
    expect(samePath('/work/clara/', '/work/clara')).toBe(true)
    expect(samePath('/work/clara', '/work/clara-worktrees/task')).toBe(false)
    expect(samePath(undefined, '/work/clara')).toBe(false)
  })
})
