import { describe, expect, it } from 'vitest'
import {
  canSubmitNewDirectory,
  directoryBrowserAvailability,
  normalizeNewDirectoryPath,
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
      hint: 'Choose a harness to browse its folders.',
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
})
