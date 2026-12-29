import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claraHubSnoozeSettingsSchema } from '@clara/api-contract'
import { DEFAULT_SNOOZE_DURATION_MS, SNOOZE_DURATIONS_MS } from '@clara/shared-types'
import { HarnessMetadataStore, type WokenThread } from '../src/harness/metadata.ts'
import { SpaceStore } from '../src/spaces/store.ts'
import { closeDatabase, openDatabase, type ClaraDatabase } from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'
import { SnoozeExpiry } from '../src/threads/snooze-expiry.ts'

const MINUTE = 60_000
const START = 1_800_000_000_000
const HARNESS = 'harness-a'

let dir: string
let db: ClaraDatabase
let metadata: HarnessMetadataStore
let settings: SettingsStore
let woken: WokenThread[]
let expiry: SnoozeExpiry

beforeEach(() => {
  vi.useFakeTimers({ now: START })
  dir = mkdtempSync(join(tmpdir(), 'clara-snooze-expiry-'))
  db = openDatabase(join(dir, 'clara.db'))
  db.prepare(
    `INSERT INTO harness_identities (harness_id, kind, first_seen_at, last_seen_at)
     VALUES (?, 'opencode', 1, 1)`
  ).run(HARNESS)
  metadata = new HarnessMetadataStore(db, new SpaceStore(db))
  settings = new SettingsStore(db)
  woken = []
  expiry = new SnoozeExpiry({
    metadata,
    durationMs: () => settings.getSnoozeDuration(),
    onWake: (thread) => woken.push(thread),
    log: () => undefined,
  })
})

afterEach(() => {
  expiry.stop()
  closeDatabase(db)
  rmSync(dir, { recursive: true, force: true })
  vi.useRealTimers()
})

describe('snooze duration setting', () => {
  it('defaults, persists, and rejects a duration that is not offered', () => {
    expect(settings.getSnoozeDuration()).toBe(DEFAULT_SNOOZE_DURATION_MS)
    settings.setSnoozeDuration(30 * MINUTE)
    expect(new SettingsStore(db).getSnoozeDuration()).toBe(30 * MINUTE)
    expect(() => settings.setSnoozeDuration(5 * MINUTE)).toThrow(/snooze\.durationMs/)
  })

  it('accepts every offered duration in the API schema', () => {
    for (const durationMs of SNOOZE_DURATIONS_MS) {
      expect(claraHubSnoozeSettingsSchema.safeParse({ durationMs }).success).toBe(true)
    }
  })

  it('reads a stored value that is no longer offered as the default', () => {
    db.prepare("INSERT INTO settings VALUES ('snooze.durationMs', '1', 1)").run()
    expect(settings.getSnoozeDuration()).toBe(DEFAULT_SNOOZE_DURATION_MS)
  })
})

describe('SnoozeExpiry', () => {
  it('returns a thread unread exactly when the snooze time has passed', () => {
    settings.setSnoozeDuration(30 * MINUTE)
    metadata.setSnoozed(HARNESS, 's1', true)

    vi.setSystemTime(START + 30 * MINUTE - 1)
    expiry.sweep()
    expect(metadata.thread(HARNESS, 's1').snoozedAt).toBe(START)
    expect(woken).toEqual([])

    vi.setSystemTime(START + 30 * MINUTE)
    expiry.sweep()
    const state = metadata.thread(HARNESS, 's1')
    expect(state.snoozedAt).toBeUndefined()
    expect(state.unreadAt).toBe(START + 30 * MINUTE)
    expect(state.inboxAt).toBe(START + 30 * MINUTE)
    expect(woken).toEqual([
      { publicID: metadata.publicIdForThread(HARNESS, 's1'), harnessID: HARNESS, threadID: 's1' },
    ])

    vi.setSystemTime(START + 31 * MINUTE)
    expiry.sweep()
    expect(woken).toHaveLength(1)
    expect(metadata.thread(HARNESS, 's1').inboxAt).toBe(START + 30 * MINUTE)
  })

  it('applies a shorter time to a thread that is already snoozed', () => {
    metadata.setSnoozed(HARNESS, 's1', true)
    vi.setSystemTime(START + 45 * MINUTE)
    expiry.sweep()
    expect(woken).toEqual([])

    settings.setSnoozeDuration(30 * MINUTE)
    expiry.sweep()
    expect(woken).toHaveLength(1)
  })

  it('keeps the first snooze time until the thread is unsnoozed', () => {
    metadata.setSnoozed(HARNESS, 's1', true)
    vi.setSystemTime(START + MINUTE)
    metadata.setSnoozed(HARNESS, 's1', true)
    expect(metadata.thread(HARNESS, 's1').snoozedAt).toBe(START)

    metadata.setSnoozed(HARNESS, 's1', false)
    expect(metadata.thread(HARNESS, 's1').snoozedAt).toBeUndefined()
    metadata.setSnoozed(HARNESS, 's1', true)
    expect(metadata.thread(HARNESS, 's1').snoozedAt).toBe(START + MINUTE)
  })

  it('skips archived threads and leaves an empty draft read', () => {
    metadata.setSnoozed(HARNESS, 'archived', true)
    metadata.setArchived(HARNESS, 'archived', true)
    metadata.setSnoozed(HARNESS, 'draft', true)
    metadata.setSignals(HARNESS, 'draft', {
      last: 'none',
      awaitingInput: false,
      lastError: false,
      planReply: false,
    })

    vi.setSystemTime(START + DEFAULT_SNOOZE_DURATION_MS)
    expiry.sweep()

    expect(woken.map((thread) => thread.threadID)).toEqual(['draft'])
    expect(metadata.thread(HARNESS, 'draft').unreadAt).toBeUndefined()
    expect(metadata.thread(HARNESS, 'archived').snoozedAt).toBe(START)
  })

  it('checks at start, then on its timer until stopped', () => {
    settings.setSnoozeDuration(30 * MINUTE)
    metadata.setSnoozed(HARNESS, 'overdue', true)
    vi.setSystemTime(START + 60 * MINUTE)
    metadata.setSnoozed(HARNESS, 'later', true)

    expiry.start()
    expect(woken.map((thread) => thread.threadID)).toEqual(['overdue'])
    vi.advanceTimersByTime(30 * MINUTE)
    expect(woken.map((thread) => thread.threadID)).toEqual(['overdue', 'later'])

    expiry.stop()
    metadata.setSnoozed(HARNESS, 'stopped', true)
    vi.advanceTimersByTime(60 * MINUTE)
    expect(woken).toHaveLength(2)
  })
})
