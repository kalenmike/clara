import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  closeDatabase,
  openDatabase,
  type ClaraDatabase,
} from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const dirs: string[] = []
let db: ClaraDatabase | undefined

function open(): SettingsStore {
  const dir = mkdtempSync(join(tmpdir(), 'clara-history-settings-'))
  dirs.push(dir)
  db = openDatabase(join(dir, 'clara.db'))
  return new SettingsStore(db)
}

afterEach(() => {
  if (db) closeDatabase(db)
  db = undefined
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('history settings', () => {
  it('defaults to off and persists the owner choice', () => {
    const settings = open()
    expect(settings.getHistoryEnabled()).toBe(false)
    expect(settings.get().history).toBe(false)

    settings.setHistoryEnabled(true)
    expect(settings.getHistoryEnabled()).toBe(true)
    expect(settings.get().history).toBe(true)

    settings.setHistoryEnabled(false)
    expect(settings.getHistoryEnabled()).toBe(false)
  })
})
