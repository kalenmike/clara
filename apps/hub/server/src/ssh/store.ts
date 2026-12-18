import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type StoredSshLink = {
  id: string
  name: string
  alias?: string
  hostname?: string
  user?: string
  port?: number
  remotePort: number
  desired: 'up' | 'down'
  /** Fingerprints of adapter pairings issued through this link. */
  adapterFingerprints: string[]
  createdAt: string
  updatedAt: string
}

type StoredFile = {
  version: 1
  links: StoredSshLink[]
}

const LINK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

/**
 * Persist SSH host links under the hub config directory. Runtime state (link
 * reachability, adapter state, logs) is never written here; only desired state
 * and non-secret connection details are stored.
 */
export class SshLinkStore {
  readonly path: string
  private readonly log?: (message: string, detail?: unknown) => void

  constructor(configDir: string, log?: (message: string, detail?: unknown) => void) {
    this.path = join(configDir, 'ssh-links.json')
    this.log = log
  }

  load(): StoredSshLink[] {
    if (!existsSync(this.path)) return []
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
    } catch (cause) {
      this.log?.('could not read ssh-links.json', cause)
      return []
    }
    const rawLinks = readRawLinks(parsed)
    if (!rawLinks) {
      this.log?.('ssh-links.json has an invalid shape; starting with no SSH links')
      return []
    }
    const links: StoredSshLink[] = []
    for (const raw of rawLinks) {
      const link = parseStoredLink(raw)
      if (link) links.push(link)
    }
    return links
  }

  save(links: readonly StoredSshLink[]): void {
    const dir = dirname(this.path)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const payload: StoredFile = {
      version: 1,
      links: links.map((link) => ({
        id: link.id,
        name: link.name,
        ...(link.alias ? { alias: link.alias } : {}),
        ...(link.hostname ? { hostname: link.hostname } : {}),
        ...(link.user ? { user: link.user } : {}),
        ...(link.port !== undefined ? { port: link.port } : {}),
        remotePort: link.remotePort,
        desired: link.desired,
        adapterFingerprints: [...link.adapterFingerprints],
        createdAt: link.createdAt,
        updatedAt: link.updatedAt,
      })),
    }
    const temp = `${this.path}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
    try {
      writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
      renameSync(temp, this.path)
    } catch (cause) {
      rmSync(temp, { force: true })
      throw cause
    }
  }
}

function readRawLinks(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value
  if (!isRecord(value)) return undefined
  return Array.isArray(value.links) ? value.links : undefined
}

function parseStoredLink(value: unknown): StoredSshLink | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || !LINK_ID.test(value.id)) return undefined
  if (typeof value.name !== 'string' || !value.name.trim()) return undefined
  if (
    typeof value.remotePort !== 'number' ||
    !Number.isInteger(value.remotePort) ||
    value.remotePort < 1 ||
    value.remotePort > 65_535
  ) {
    return undefined
  }
  const desired = value.desired === 'up' ? 'up' : 'down'
  const createdAt = validTimestamp(value.createdAt) ?? new Date(0).toISOString()
  const updatedAt = validTimestamp(value.updatedAt) ?? createdAt
  const fingerprints = Array.isArray(value.adapterFingerprints)
    ? [
        ...new Set(
          value.adapterFingerprints.filter(
            (entry): entry is string =>
              typeof entry === 'string' && entry.length > 0 && entry.length <= 256
          )
        ),
      ]
    : []
  return {
    id: value.id,
    name: value.name.trim().slice(0, 128),
    ...(typeof value.alias === 'string' && value.alias ? { alias: value.alias } : {}),
    ...(typeof value.hostname === 'string' && value.hostname ? { hostname: value.hostname } : {}),
    ...(typeof value.user === 'string' && value.user ? { user: value.user } : {}),
    ...(typeof value.port === 'number' &&
    Number.isInteger(value.port) &&
    value.port >= 1 &&
    value.port <= 65_535
      ? { port: value.port }
      : {}),
    remotePort: value.remotePort,
    desired,
    adapterFingerprints: fingerprints,
    createdAt,
    updatedAt,
  }
}

function validTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return undefined
  return new Date(time).toISOString()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
