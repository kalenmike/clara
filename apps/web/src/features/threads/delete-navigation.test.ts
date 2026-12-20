import { describe, expect, it } from 'vitest'
import { deleteNavigationPath } from './delete-navigation'

const thread = { id: 'thread-1', spaceID: 'space-1' }
const other = { id: 'thread-2', spaceID: 'space-1' }
const sameIDOtherSpace = { id: 'thread-1', spaceID: 'space-2' }

describe('deleteNavigationPath', () => {
  it('returns the Space start path when the deleted thread is still on screen', () => {
    expect(deleteNavigationPath('/s/space-1/t/thread-1', [thread])).toBe('/s/space-1')
  })

  it('returns null after the user moved to another thread or surface', () => {
    expect(deleteNavigationPath('/s/space-1/t/thread-2', [thread])).toBeNull()
    expect(deleteNavigationPath('/s/space-1', [thread])).toBeNull()
    expect(deleteNavigationPath('/settings', [thread])).toBeNull()
  })

  it('navigates only when the active route belongs to the completed delete batch', () => {
    expect(deleteNavigationPath('/s/space-1/t/thread-2', [thread, other])).toBe('/s/space-1')
    expect(deleteNavigationPath('/s/space-1/t/thread-2', [thread])).toBeNull()
  })

  it('matches encoded Space IDs and trailing slashes', () => {
    const encoded = { id: 'thread-1', spaceID: 's/a b' }
    expect(deleteNavigationPath('/s/s%2Fa%20b/t/thread-1/', [encoded])).toBe('/s/s%2Fa%20b')
  })

  it('requires the Space segment to match when the thread names one', () => {
    expect(deleteNavigationPath('/s/space-2/t/thread-1', [thread])).toBeNull()
    expect(deleteNavigationPath('/s/space-2/t/thread-1', [sameIDOtherSpace])).toBe('/s/space-2')
  })

  it('falls back to the Space on the active route when the record omits it', () => {
    expect(deleteNavigationPath('/s/space-9/t/thread-1', [{ id: 'thread-1' }])).toBe('/s/space-9')
  })
})
