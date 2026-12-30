import { describe, expect, it } from 'vitest'
import {
  canSubmitNewDirectory,
  directoryBrowserAvailability,
  filterVisibleDirectoryEntries,
  normalizeNewDirectoryPath,
  resolveTypedDirectoryPath,
  shouldFallbackFromInitialDirectory,
  trimDirectoryPickerPath,
} from './directory-picker'

describe('directory picker helpers', () => {
  it('trims an initial path and treats a blank value as home', () => {
    expect(trimDirectoryPickerPath('  /work/app  ')).toBe('/work/app')
    expect(trimDirectoryPickerPath('   ')).toBeUndefined()
    expect(trimDirectoryPickerPath(undefined)).toBeUndefined()
  })

  it('normalizes relative folder input and requires a loaded parent', () => {
    expect(normalizeNewDirectoryPath('  work/app  ')).toBe('work/app')
    expect(canSubmitNewDirectory('  work/app  ', true)).toBe(true)
    expect(canSubmitNewDirectory('   ', true)).toBe(false)
    expect(canSubmitNewDirectory('work/app', false)).toBe(false)
  })

  it('falls back from a failing initial path once', () => {
    const base = {
      open: true,
      currentPath: '/missing',
      initialPath: '/missing',
      isError: true,
      alreadyFellBack: false,
    }
    expect(shouldFallbackFromInitialDirectory(base)).toBe(true)
    expect(shouldFallbackFromInitialDirectory({ ...base, alreadyFellBack: true })).toBe(false)
    expect(shouldFallbackFromInitialDirectory({ ...base, currentPath: '/other' })).toBe(false)
    expect(shouldFallbackFromInitialDirectory({ ...base, initialPath: undefined })).toBe(false)
    expect(shouldFallbackFromInitialDirectory({ ...base, isError: false })).toBe(false)
    expect(shouldFallbackFromInitialDirectory({ ...base, open: false })).toBe(false)
    expect(
      shouldFallbackFromInitialDirectory({
        ...base,
        currentPath: undefined,
        alreadyFellBack: true,
      })
    ).toBe(false)
  })

  it('explains when browsing is unavailable and keeps manual entry possible', () => {
    expect(directoryBrowserAvailability(undefined)).toEqual({
      available: false,
      hint: 'Choose a device to browse its folders.',
    })
    const offline = directoryBrowserAvailability({
      online: false,
      capabilities: { directories: { list: true } },
    })
    expect(offline.available).toBe(false)
    expect(offline.hint).toContain('offline')
    expect(offline.hint).toContain('manually')

    const unsupported = directoryBrowserAvailability({
      online: true,
      capabilities: { directories: { list: false } },
    })
    expect(unsupported.available).toBe(false)
    expect(unsupported.hint).toContain('update the adapter')

    expect(
      directoryBrowserAvailability({
        online: true,
        capabilities: { directories: { list: true } },
      })
    ).toEqual({ available: true })
  })

  it('filters hidden directory entries unless hidden entries are shown', () => {
    const entries = [{ name: 'src' }, { name: '.git' }, { name: 'docs' }]
    expect(filterVisibleDirectoryEntries(entries, false)).toEqual([
      { name: 'src' },
      { name: 'docs' },
    ])
    const all = filterVisibleDirectoryEntries(entries, true)
    expect(all).toEqual(entries)
    expect(all).not.toBe(entries)
  })

  it('resolves typed directory paths against the current folder or home', () => {
    const context = { currentPath: '/work/app', home: '/home/me' }
    expect(resolveTypedDirectoryPath('   ', context)).toBeUndefined()
    expect(resolveTypedDirectoryPath('~', context)).toBe('/home/me')
    expect(resolveTypedDirectoryPath('  ~  ', context)).toBe('/home/me')
    expect(resolveTypedDirectoryPath('~', { currentPath: '/work/app' })).toBeUndefined()
    expect(resolveTypedDirectoryPath('~/projects', context)).toBe('/home/me/projects')
    expect(resolveTypedDirectoryPath('~/../projects', context)).toBe('/home/projects')
    expect(resolveTypedDirectoryPath('~/projects', { currentPath: '/work/app' })).toBe('~/projects')
    expect(resolveTypedDirectoryPath('~\\projects', { home: 'C:\\Users\\me' })).toBe(
      'C:\\Users\\me\\projects'
    )
  })

  it('resolves relative paths against the current folder and falls back to home', () => {
    const context = { currentPath: '/work/app', home: '/home/me' }
    expect(resolveTypedDirectoryPath('..', context)).toBe('/work')
    expect(resolveTypedDirectoryPath('../sibling', context)).toBe('/work/sibling')
    expect(resolveTypedDirectoryPath('./child', context)).toBe('/work/app/child')
    expect(resolveTypedDirectoryPath('.', context)).toBe('/work/app')
    expect(resolveTypedDirectoryPath('child', context)).toBe('/work/app/child')
    expect(resolveTypedDirectoryPath('..', { home: '/home/me' })).toBe('/home')
    expect(resolveTypedDirectoryPath('  ../sibling  ', {})).toBe('../sibling')
  })

  it('normalizes absolute paths and clamps parent segments at the root', () => {
    expect(resolveTypedDirectoryPath('/work/./app/../app/child', {})).toBe('/work/app/child')
    expect(resolveTypedDirectoryPath('  /work//app/  ', {})).toBe('/work/app')
    expect(resolveTypedDirectoryPath('/../../work', {})).toBe('/work')
    expect(resolveTypedDirectoryPath('/..', {})).toBe('/')
    expect(resolveTypedDirectoryPath('../../..', { currentPath: '/work/app' })).toBe('/')
  })

  it('preserves Windows drive style and casing for absolute and relative paths', () => {
    expect(resolveTypedDirectoryPath('C:\\Users\\me\\..\\other', {})).toBe('C:\\Users\\other')
    expect(resolveTypedDirectoryPath('c:/Users/./me/../other', {})).toBe('c:/Users/other')
    expect(resolveTypedDirectoryPath('D:\\..\\work', {})).toBe('D:\\work')
    expect(resolveTypedDirectoryPath('..\\other', { currentPath: 'C:\\Users\\me' })).toBe(
      'C:\\Users\\other'
    )
    expect(resolveTypedDirectoryPath('..', { currentPath: 'C:\\' })).toBe('C:\\')
    expect(resolveTypedDirectoryPath('~/projects', { home: 'C:\\Users\\me' })).toBe(
      'C:\\Users\\me\\projects'
    )
  })

  it('normalizes UNC and mixed-separator paths', () => {
    expect(resolveTypedDirectoryPath('\\\\server\\share\\a\\..\\b', {})).toBe(
      '\\\\server\\share\\b'
    )
    expect(resolveTypedDirectoryPath('\\\\server\\share\\..\\..', {})).toBe('\\\\server\\share')
    expect(resolveTypedDirectoryPath('C:\\Users/me/..\\other', {})).toBe('C:\\Users\\other')
    expect(resolveTypedDirectoryPath('/work//app/./child', {})).toBe('/work/app/child')
  })
})
