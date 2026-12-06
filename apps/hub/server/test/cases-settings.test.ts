import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import {
  closeDatabase,
  DEFAULT_SETTINGS,
  openDatabase,
  schemaVersion,
  SCHEMA_VERSION,
} from '../src/store/database.ts'
import { DEFAULT_CASES_SETTINGS, SettingsStore } from '../src/store/settings.ts'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-cases-settings-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('Case settings', () => {
  it('seeds safe defaults on a new database', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const settings = new SettingsStore(db)
      expect(settings.getCases()).toEqual(DEFAULT_CASES_SETTINGS)
      expect(settings.get().cases).toEqual(DEFAULT_CASES_SETTINGS)
    } finally {
      closeDatabase(db)
    }
  })

  it('persists a full update and a partial update', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const settings = new SettingsStore(db)
      settings.setCases({
        enabled: true,
        target: 'fixed',
        adapterId: 'adapter-1',
        provider: 'local',
        model: 'qwen',
        userTurnThreshold: 5,
        assistantMessageInterval: 20,
        minSummaryIntervalMs: 60_000,
      })
      expect(settings.getCases()).toMatchObject({
        enabled: true,
        target: 'fixed',
        adapterId: 'adapter-1',
        provider: 'local',
        model: 'qwen',
        userTurnThreshold: 5,
        assistantMessageInterval: 20,
        minSummaryIntervalMs: 60_000,
      })

      settings.updateCases({ target: 'thread', model: 'same-as-thread' })
      expect(settings.getCases()).toMatchObject({
        enabled: true,
        target: 'thread',
        adapterId: 'adapter-1',
        provider: 'local',
        model: 'same-as-thread',
      })
    } finally {
      closeDatabase(db)
    }
  })

  it('reopens the database with the saved Case settings', () => {
    const path = join(tempDir(), 'clara.db')
    const first = openDatabase(path)
    new SettingsStore(first).setCases({
      ...DEFAULT_CASES_SETTINGS,
      enabled: true,
      target: 'fixed',
      model: 'model-1',
    })
    closeDatabase(first)

    const second = openDatabase(path)
    try {
      expect(new SettingsStore(second).getCases()).toMatchObject({
        enabled: true,
        target: 'fixed',
        model: 'model-1',
      })
    } finally {
      closeDatabase(second)
    }
  })

  it('rejects invalid Case settings before writing', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const settings = new SettingsStore(db)
      const current = settings.getCases()

      expect(() => settings.setCases({ ...current, enabled: 'yes' as never })).toThrow(/boolean/)
      expect(() => settings.setCases({ ...current, target: 'other' as never })).toThrow(
        /cases\.target/
      )
      expect(() => settings.setCases({ ...current, adapterId: 1 as never })).toThrow(
        /cases\.adapterId.*string/
      )
      expect(() => settings.setCases({ ...current, userTurnThreshold: 0 })).toThrow(
        /cases\.userTurnThreshold/
      )
      expect(() => settings.setCases({ ...current, assistantMessageInterval: 0 })).toThrow(
        /cases\.assistantMessageInterval/
      )
      expect(() => settings.setCases({ ...current, minSummaryIntervalMs: -1 })).toThrow(
        /cases\.minSummaryIntervalMs/
      )

      expect(settings.getCases()).toEqual(current)
    } finally {
      closeDatabase(db)
    }
  })

  it('falls back to defaults when a Case key is missing or unreadable', () => {
    const db = openDatabase(join(tempDir(), 'clara.db'))
    try {
      const settings = new SettingsStore(db)
      settings.updateCases({ enabled: true, model: 'kept' })

      db.prepare('DELETE FROM settings WHERE key = ?').run('cases.target')
      db.prepare('UPDATE settings SET value = ? WHERE key = ?').run('not json', 'cases.enabled')
      db.prepare('UPDATE settings SET value = ? WHERE key = ?').run('0', 'cases.userTurnThreshold')

      expect(settings.getCases()).toEqual({
        ...DEFAULT_CASES_SETTINGS,
        model: 'kept',
      })
    } finally {
      closeDatabase(db)
    }
  })

  it('adds Case settings when upgrading a database that predates them', () => {
    const path = join(tempDir(), 'clara.db')
    const legacy = new Database(path)
    legacy.exec(
      'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)'
    )
    const insert = legacy.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    const now = Date.now()
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      if (key.startsWith('cases.')) continue
      insert.run(key, JSON.stringify(value), now)
    }
    legacy.pragma('user_version = 26')
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      expect(new SettingsStore(db).getCases()).toEqual(DEFAULT_CASES_SETTINGS)
      const keys = db.prepare("SELECT key FROM settings WHERE key LIKE 'cases.%'").all() as Array<{
        key: string
      }>
      expect(keys.map((row) => row.key).sort()).toEqual(
        Object.keys(DEFAULT_SETTINGS)
          .filter((key) => key.startsWith('cases.'))
          .sort()
      )
    } finally {
      closeDatabase(db)
    }
  })
})
