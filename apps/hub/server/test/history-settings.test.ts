import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import {
  closeDatabase,
  openDatabase,
  schemaVersion,
  SCHEMA_VERSION,
} from '../src/store/database.ts'
import { SettingsStore } from '../src/store/settings.ts'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-history-settings-'))
  dirs.push(dir)
  return dir
}

describe('history setting', () => {
  it('defaults off and persists the owner choice across reopens', () => {
    const path = join(tempDir(), 'clara.db')
    const first = openDatabase(path)
    try {
      const settings = new SettingsStore(first)
      expect(settings.getHistoryEnabled()).toBe(false)
      expect(settings.get().history).toBe(false)
      settings.setHistoryEnabled(true)
      expect(settings.getHistoryEnabled()).toBe(true)
      expect(settings.get().history).toBe(true)
      expect(() => settings.setHistoryEnabled('yes' as never)).toThrow(/boolean/)
    } finally {
      closeDatabase(first)
    }
    const second = openDatabase(path)
    try {
      expect(new SettingsStore(second).getHistoryEnabled()).toBe(true)
    } finally {
      closeDatabase(second)
    }
  })

  it('adds history.enabled and the capture metadata table to an existing database', () => {
    const path = join(tempDir(), 'clara.db')
    const legacy = new Database(path)
    legacy.exec(
      'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)'
    )
    legacy.pragma('user_version = 31')
    legacy.close()

    const db = openDatabase(path)
    try {
      expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
      expect(new SettingsStore(db).getHistoryEnabled()).toBe(false)
      const policy = new SettingsStore(db).getHistoryPolicy()
      expect(policy).toEqual({ archiveSealDays: 30, retentionDays: 0 })
      const row = db.prepare("SELECT value FROM settings WHERE key = 'history.enabled'").get() as {
        value: string
      }
      expect(JSON.parse(row.value)).toBe(false)
      const columns = db.prepare('PRAGMA table_info(history_threads)').all() as Array<{
        name: string
      }>
      expect(columns.map((column) => column.name)).toEqual(
        expect.arrayContaining([
          'thread_id',
          'status',
          'last_capture_at',
          'last_error',
          'gap',
          'snapshot_digest',
        ])
      )
      expect(columns.map((column) => column.name)).not.toContain('message_json')
      expect(columns.map((column) => column.name)).not.toContain('message_body')
      const maintenanceColumns = db
        .prepare('PRAGMA table_info(history_maintenance)')
        .all() as Array<{ name: string }>
      expect(maintenanceColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['status', 'last_run_at', 'last_finished_at', 'last_error'])
      )
      expect(maintenanceColumns.map((column) => column.name)).not.toContain('message_body')
    } finally {
      closeDatabase(db)
    }
  })

  it('persists and validates archive seal and retention ages', () => {
    const path = join(tempDir(), 'clara.db')
    const db = openDatabase(path)
    try {
      const settings = new SettingsStore(db)
      expect(settings.getHistoryPolicy()).toEqual({ archiveSealDays: 30, retentionDays: 0 })
      settings.setHistoryArchiveSealDays(14)
      settings.setHistoryRetentionDays(90)
      expect(settings.getHistoryPolicy()).toEqual({ archiveSealDays: 14, retentionDays: 90 })
      settings.setHistoryPolicy({ archiveSealDays: 0 })
      expect(settings.getHistoryPolicy()).toEqual({ archiveSealDays: 0, retentionDays: 90 })
      expect(() => settings.setHistoryArchiveSealDays(-1)).toThrow(/history\.archiveSealDays/)
      expect(() => settings.setHistoryRetentionDays(1.5)).toThrow(/history\.retentionDays/)
      expect(() => settings.setHistoryPolicy({ retentionDays: Number.NaN })).toThrow(
        /history\.retentionDays/
      )
    } finally {
      closeDatabase(db)
    }
  })
})
