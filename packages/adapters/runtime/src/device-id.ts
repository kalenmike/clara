import { randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readJsonFile } from './config.ts'
import { claraPaths } from './paths.ts'

function readID(path: string): string | undefined {
  const id = readJsonFile<{ id?: unknown }>(path)?.id
  return typeof id === 'string' && id.trim() ? id.trim() : undefined
}

/**
 * The ID every adapter in this Clara config directory shares, created by
 * whichever adapter starts first. A read-only directory yields none, and the
 * hub then groups by hostname.
 */
export function readDeviceID(
  path: string = join(claraPaths().configDir, 'device.json')
): string | undefined {
  const existing = readID(path)
  if (existing) return existing
  const id = randomUUID()
  const temporary = `${path}.${process.pid}.${id}.tmp`
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  } catch {
    return undefined
  }
  try {
    writeFileSync(temporary, `${JSON.stringify({ id }, null, 2)}\n`, { mode: 0o600 })
    // Linking fails when another adapter created the file first, so adapters
    // that start together still agree on one ID.
    linkSync(temporary, path)
    return id
  } catch {
    return readID(path)
  } finally {
    rmSync(temporary, { force: true })
  }
}
