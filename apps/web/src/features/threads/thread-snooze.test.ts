import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { isSnoozedThread, snoozeMetadata, unsnoozeMetadata } from './thread-snooze'

function thread(metadata?: ClaraThread['metadata']): ClaraThread {
  return { metadata } as ClaraThread
}

describe('isSnoozedThread', () => {
  it('reads only the snoozed metadata key', () => {
    expect(isSnoozedThread(thread())).toBe(false)
    expect(isSnoozedThread(thread({ snoozed: 'true' }))).toBe(false)
    expect(isSnoozedThread(thread({ snoozed: true }))).toBe(true)
  })
})

describe('snoozeMetadata', () => {
  it('keeps metadata written by other clients', () => {
    expect(snoozeMetadata({ pinned: true })).toEqual({ pinned: true, snoozed: true })
    expect(snoozeMetadata(undefined)).toEqual({ snoozed: true })
  })
})

describe('unsnoozeMetadata', () => {
  it('removes only the snooze marker', () => {
    expect(unsnoozeMetadata({ pinned: true, snoozed: true, note: 'keep' })).toEqual({
      pinned: true,
      note: 'keep',
    })
  })

  it('returns an empty object when nothing else is stored', () => {
    expect(unsnoozeMetadata({ snoozed: true })).toEqual({})
    expect(unsnoozeMetadata(undefined)).toEqual({})
  })
})
