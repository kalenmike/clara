import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openSqlite } from '@clara/sqlite'
import type { PanelConnectionTransport } from '@clara/shared-types'

/** One adapter pairing as stored by the hub, for local status commands. */
export type PairedAdapterStatus = {
  id: string
  kind: string
  label: string
  online: boolean
  transport: PanelConnectionTransport
  version?: string
  host?: {
    hostname?: string
    platform?: string
    arch?: string
    container?: string
    installMethod?: string
  }
  lastSeenAt?: number
}

type ConnectionRow = {
  id: string
  kind: string
  label: string
  adapter_version: string | null
  host_json: string | null
  transport: string | null
  online: number
  last_seen_at: number | null
}

/**
 * Read the paired adapters directly from the hub database. The status command
 * uses a read-only connection so it also works while the hub is running and
 * never creates or migrates a database just to render a report.
 */
export function readPairedAdapters(
  dataDir: string,
  env: NodeJS.ProcessEnv = process.env
): PairedAdapterStatus[] {
  const dbPath = env.CLARA_DB_PATH?.trim() || join(dataDir, 'clara.db')
  if (!existsSync(dbPath)) return []

  let db: ReturnType<typeof openSqlite>
  try {
    db = openSqlite(dbPath, { readonly: true, fileMustExist: true })
  } catch {
    return []
  }

  try {
    const rows = db
      .prepare(
        `SELECT id, kind, label, adapter_version, host_json, transport, online, last_seen_at
           FROM harness_connections
          WHERE forgotten_at IS NULL
          ORDER BY created_at ASC`
      )
      .all() as ConnectionRow[]
    return rows.map(toPairedAdapter)
  } catch {
    // A pre-harness or partially migrated database has no status shape yet.
    return []
  } finally {
    db.close()
  }
}

function toPairedAdapter(row: ConnectionRow): PairedAdapterStatus {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    online: row.online === 1,
    transport:
      row.transport === 'relay' ? 'relay' : row.transport === 'forward' ? 'forward' : 'local',
    ...(row.adapter_version ? { version: row.adapter_version } : {}),
    ...(parseHost(row.host_json) ?? {}),
    ...(row.last_seen_at !== null ? { lastSeenAt: row.last_seen_at } : {}),
  }
}

function parseHost(value: string | null): { host: PairedAdapterStatus['host'] } | undefined {
  if (!value) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    return undefined
  }
  if (!isRecord(parsed)) return undefined
  const container = isRecord(parsed.container)
    ? typeof parsed.container.runtime === 'string'
      ? parsed.container.runtime
      : 'other'
    : undefined
  const host = {
    ...(typeof parsed.hostname === 'string' ? { hostname: parsed.hostname } : {}),
    ...(typeof parsed.platform === 'string' ? { platform: parsed.platform } : {}),
    ...(typeof parsed.arch === 'string' ? { arch: parsed.arch } : {}),
    ...(container ? { container } : {}),
    ...(typeof parsed.installMethod === 'string' ? { installMethod: parsed.installMethod } : {}),
  }
  return Object.keys(host).length > 0 ? { host } : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
