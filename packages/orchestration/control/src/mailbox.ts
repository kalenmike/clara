import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ServiceName } from './services.ts'

export type ControlAction = 'start' | 'stop' | 'restart'

/**
 * A per-service request the running supervisor reads on its poll interval.
 *
 * The supervisor keeps one service set for the whole stack, so a target start,
 * stop, or restart cannot be expressed by signalling the supervisor. The CLI
 * leaves this request next to `stop.request` and the supervisor answers with a
 * result that carries the same id.
 */
export type ControlRequest = {
  schemaVersion: 1
  id: string
  supervisorPid: number
  action: ControlAction
  services: ServiceName[]
  requestedAt: string
  requestedBy?: string
}

export type ControlServiceResult = {
  name: ServiceName
  state: 'running' | 'stopped' | 'failed'
  /** The service was already in the requested state. */
  already: boolean
  error?: string
}

export type ControlResult = {
  schemaVersion: 1
  id: string
  supervisorPid: number
  action: ControlAction
  /** True when every requested service reached the requested state. */
  ok: boolean
  services: ControlServiceResult[]
  finishedAt: string
}

const SERVICE_NAMES: readonly ServiceName[] = ['hub', 'engine', 'web', 'lab', 'panel', 'voice']

function isServiceName(value: unknown): value is ServiceName {
  return typeof value === 'string' && SERVICE_NAMES.includes(value as ServiceName)
}

function isAction(value: unknown): value is ControlAction {
  return value === 'start' || value === 'stop' || value === 'restart'
}

export function readControlRequest(file: string): ControlRequest | undefined {
  try {
    if (!existsSync(file)) return undefined
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<ControlRequest>
    if (value?.schemaVersion !== 1) return undefined
    if (typeof value.id !== 'string' || value.id.length === 0) return undefined
    if (!Number.isInteger(value.supervisorPid) || (value.supervisorPid ?? 0) <= 0) return undefined
    if (!isAction(value.action)) return undefined
    if (!Array.isArray(value.services) || value.services.length === 0) return undefined
    if (!value.services.every(isServiceName)) return undefined
    return {
      schemaVersion: 1,
      id: value.id,
      supervisorPid: value.supervisorPid as number,
      action: value.action,
      services: [...value.services],
      requestedAt:
        typeof value.requestedAt === 'string' ? value.requestedAt : new Date().toISOString(),
      ...(typeof value.requestedBy === 'string' ? { requestedBy: value.requestedBy } : {}),
    }
  } catch {
    return undefined
  }
}

export function writeControlRequest(file: string, request: ControlRequest): void {
  writeJson(file, request)
}

export function clearControlRequest(file: string): void {
  rmSync(file, { force: true })
}

export function readControlResult(file: string): ControlResult | undefined {
  try {
    if (!existsSync(file)) return undefined
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<ControlResult>
    if (value?.schemaVersion !== 1) return undefined
    if (typeof value.id !== 'string' || value.id.length === 0) return undefined
    if (!Number.isInteger(value.supervisorPid) || (value.supervisorPid ?? 0) <= 0) return undefined
    if (!isAction(value.action)) return undefined
    if (!Array.isArray(value.services)) return undefined
    const services: ControlServiceResult[] = []
    for (const item of value.services) {
      if (!item || !isServiceName(item.name)) return undefined
      if (item.state !== 'running' && item.state !== 'stopped' && item.state !== 'failed')
        return undefined
      services.push({
        name: item.name,
        state: item.state,
        already: item.already === true,
        ...(typeof item.error === 'string' ? { error: item.error } : {}),
      })
    }
    return {
      schemaVersion: 1,
      id: value.id,
      supervisorPid: value.supervisorPid as number,
      action: value.action,
      ok: value.ok === true,
      services,
      finishedAt:
        typeof value.finishedAt === 'string' ? value.finishedAt : new Date().toISOString(),
    }
  } catch {
    return undefined
  }
}

export function writeControlResult(file: string, result: ControlResult): void {
  writeJson(file, result)
}

export function clearControlResult(file: string): void {
  rmSync(file, { force: true })
}

/** Write atomically so a polling supervisor never reads half a request. */
function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  try {
    renameSync(temp, file)
  } catch (cause) {
    rmSync(temp, { force: true })
    throw cause
  }
}
