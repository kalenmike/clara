import { beforeEach, describe, expect, it } from 'vitest'
import {
  activeThreadIDFor,
  lastChatEntryPath,
  rememberActiveThread,
  rememberChatRoute,
  resetActiveThreads,
} from '@/features/spaces/active-thread'
import { deleteNavigationPath, forgetDeletedActiveThreads } from './delete-navigation'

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

describe('forgetDeletedActiveThreads', () => {
  beforeEach(() => {
    resetActiveThreads()
  })

  it('forgets the deleted thread in its Space and keeps other Spaces', () => {
    rememberActiveThread('space-1', 'thread-1')
    rememberActiveThread('space-2', 'thread-2')
    forgetDeletedActiveThreads('/s/space-1', [thread])
    expect(activeThreadIDFor('space-1')).toBeNull()
    expect(activeThreadIDFor('space-2')).toBe('thread-2')
  })

  it('does not clear a newer active thread with the same Space', () => {
    rememberActiveThread('space-1', 'thread-2')
    forgetDeletedActiveThreads('/s/space-1/t/thread-2', [thread])
    expect(activeThreadIDFor('space-1')).toBe('thread-2')
  })

  it('uses the active route Space when the deleted record omits it', () => {
    rememberActiveThread('space-9', 'thread-1')
    forgetDeletedActiveThreads('/s/space-9/t/thread-1', [{ id: 'thread-1' }])
    expect(activeThreadIDFor('space-9')).toBeNull()
  })

  it('falls back to the deleted thread Space when it was the remembered chat route', () => {
    rememberChatRoute('/s/space-1/t/thread-1')
    forgetDeletedActiveThreads('/s/space-1/t/thread-1', [thread])
    expect(lastChatEntryPath()).toBe('/s/space-1')
  })
})
