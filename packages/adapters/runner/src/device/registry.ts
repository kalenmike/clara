import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  consumerFilePath,
  deviceConsumersDir,
  isAlive,
  readJson,
  writeJsonAtomic,
} from './paths.ts'
import { parseRunnerWorkspaces, parseStringArray } from './state.ts'
import type { RunnerConsumer } from './types.ts'

/** Default consumer staleness window; consumers heartbeat every 20s. */
export const CONSUMER_STALE_MS = 60_000
export const CONSUMER_HEARTBEAT_MS = 20_000

function parseConsumer(value: unknown): RunnerConsumer | undefined {
  if (!value || typeof value !== 'object') return undefined
  const entry = value as Record<string, unknown>
  if (typeof entry.id !== 'string' || !entry.id) return undefined
  if (entry.kind !== 'hub' && entry.kind !== 'adapter') return undefined
  if (typeof entry.pid !== 'number' || !Number.isInteger(entry.pid) || entry.pid <= 0) {
    return undefined
  }
  if (typeof entry.machine !== 'string') return undefined
  if (typeof entry.updatedAt !== 'number' || !Number.isFinite(entry.updatedAt)) return undefined
  return {
    id: entry.id,
    kind: entry.kind,
    ...(typeof entry.name === 'string' && entry.name ? { name: entry.name } : {}),
    pid: entry.pid,
    machine: entry.machine,
    workspaces: parseRunnerWorkspaces(entry.workspaces),
    labels: parseStringArray(entry.labels),
    capabilities: ['script'],
    updatedAt: entry.updatedAt,
  }
}

export function readConsumers(env: NodeJS.ProcessEnv = process.env): RunnerConsumer[] {
  let names: string[]
  try {
    names = readdirSync(deviceConsumersDir(env))
  } catch {
    return []
  }
  const consumers: RunnerConsumer[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const consumer = parseConsumer(readJson(join(deviceConsumersDir(env), name)))
    if (consumer) consumers.push(consumer)
  }
  return consumers.sort((a, b) => a.id.localeCompare(b.id))
}

export function readConsumer(env: NodeJS.ProcessEnv, id: string): RunnerConsumer | undefined {
  return parseConsumer(readJson(consumerFilePath(env, id)))
}

export function writeConsumer(env: NodeJS.ProcessEnv, consumer: RunnerConsumer): void {
  writeJsonAtomic(consumerFilePath(env, consumer.id), consumer)
}

export const registerConsumer = writeConsumer

export function removeConsumer(env: NodeJS.ProcessEnv, id: string): void {
  rmSync(consumerFilePath(env, id), { force: true })
}

export const releaseConsumer = removeConsumer

/** A consumer is live while its pid exists and its heartbeat is fresh. */
export function isConsumerLive(consumer: RunnerConsumer, now: number, staleMs: number): boolean {
  return isAlive(consumer.pid) && now - consumer.updatedAt <= staleMs
}

export function liveConsumers(
  env: NodeJS.ProcessEnv = process.env,
  now: number = Date.now(),
  staleMs: number = CONSUMER_STALE_MS
): RunnerConsumer[] {
  return readConsumers(env).filter((consumer) => isConsumerLive(consumer, now, staleMs))
}

/**
 * Remove stale consumer files. Re-read before removing so a consumer that
 * heartbeats during the scan is never reaped.
 */
export function cleanupStaleConsumers(
  env: NodeJS.ProcessEnv = process.env,
  now: number = Date.now(),
  staleMs: number = CONSUMER_STALE_MS
): string[] {
  const removed: string[] = []
  for (const consumer of readConsumers(env)) {
    if (isConsumerLive(consumer, now, staleMs)) continue
    const again = readConsumer(env, consumer.id)
    if (!again || again.updatedAt !== consumer.updatedAt) continue
    if (isConsumerLive(again, now, staleMs)) continue
    removeConsumer(env, consumer.id)
    removed.push(consumer.id)
  }
  return removed
}
