import { spawn as defaultSpawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { OpenCodeGateway, type OpenCodeProbe } from './opencode.ts'

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000
const DEFAULT_POLL_INTERVAL_MS = 100
const MAX_OUTPUT_CHARS = 4_000
const TAIL_MAX_CHARS = 400

export type LocalServiceRegistration = {
  url: string
  password?: string
  pid?: number
  id?: string
  version?: string
}

export type LocalServiceEndpoint = {
  registration: LocalServiceRegistration
  url: string
  pid?: number
  version?: string
  gateway: OpenCodeGateway
}

export type LocalServiceStartResult =
  | { ok: true; endpoint: LocalServiceEndpoint; probe: OpenCodeProbe }
  | { ok: false; message: string }

export type LocalServiceOptions = {
  fetch?: typeof globalThis.fetch
  password?: string
}

export type EnsureLocalServiceOptions = LocalServiceOptions & {
  env?: NodeJS.ProcessEnv
  spawn?: typeof import('node:child_process').spawn
  startupTimeoutMs?: number
  pollIntervalMs?: number
}

export function readLocalServiceRegistration(
  env: NodeJS.ProcessEnv = process.env
): LocalServiceRegistration | undefined {
  const stateHome =
    env.XDG_STATE_HOME?.trim() || join(env.HOME?.trim() || homedir(), '.local', 'state')
  const path = join(stateHome, 'opencode', 'service.json')
  try {
    if (!existsSync(path)) return undefined
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    const record = parsed as Record<string, unknown>
    if (typeof record.url !== 'string' || record.url.trim().length === 0) return undefined
    const registration: LocalServiceRegistration = { url: record.url }
    if (typeof record.password === 'string') registration.password = record.password
    if (typeof record.pid === 'number' && Number.isFinite(record.pid)) {
      registration.pid = record.pid
    }
    if (typeof record.id === 'string') registration.id = record.id
    if (typeof record.version === 'string') registration.version = record.version
    return registration
  } catch {
    return undefined
  }
}

export function createLocalServiceGateway(
  registration: LocalServiceRegistration,
  options?: LocalServiceOptions
): OpenCodeGateway {
  return new OpenCodeGateway({
    url: registration.url,
    username: 'opencode',
    password: registration.password ?? options?.password,
    mode: 'service',
    ...(registration.pid !== undefined ? { pid: registration.pid } : {}),
    ...(options?.fetch ? { fetch: options.fetch } : {}),
  })
}

export async function probeLocalService(
  registration: LocalServiceRegistration,
  timeoutMs: number,
  options?: LocalServiceOptions
): Promise<{ gateway: OpenCodeGateway; probe: OpenCodeProbe }> {
  const gateway = createLocalServiceGateway(registration, options)
  const probe = await gateway.probe(timeoutMs)
  return { gateway, probe }
}

export async function ensureLocalService(
  binary: string,
  options: EnsureLocalServiceOptions = {}
): Promise<LocalServiceStartResult> {
  const env = { ...process.env, ...(options.env ?? {}) }
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const gatewayOptions: LocalServiceOptions = {
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.password !== undefined ? { password: options.password } : {}),
  }

  const existing = readLocalServiceRegistration(env)
  if (existing) {
    const { gateway, probe } = await probeLocalService(
      existing,
      Math.min(1_000, startupTimeoutMs),
      gatewayOptions
    )
    if (probe.ok) {
      return { ok: true, endpoint: endpointFrom(existing, gateway, probe), probe }
    }
    if (probe.code === 'auth' || probe.code === 'http') {
      return { ok: false, message: describeProbeFailure(existing, probe) }
    }
  }

  return startLocalService({
    binary,
    env,
    gatewayOptions,
    startupTimeoutMs,
    pollIntervalMs,
    spawn: options.spawn ?? defaultSpawn,
  })
}

type StartLocalServiceOptions = {
  binary: string
  env: NodeJS.ProcessEnv
  gatewayOptions: LocalServiceOptions
  startupTimeoutMs: number
  pollIntervalMs: number
  spawn: typeof import('node:child_process').spawn
}

function startLocalService(options: StartLocalServiceOptions): Promise<LocalServiceStartResult> {
  let child: ChildProcess
  try {
    child = options.spawn(options.binary, ['service', 'start'], {
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
  } catch (cause) {
    return Promise.resolve({
      ok: false,
      message: `Could not start OpenCode local service at ${options.binary}: ${errorMessage(cause)}`,
    })
  }

  return new Promise<LocalServiceStartResult>((resolve) => {
    const deadline = Date.now() + options.startupTimeoutMs
    const secrets = new Set<string>()
    if (options.gatewayOptions.password) secrets.add(options.gatewayOptions.password)
    let settled = false
    let pollTimer: ReturnType<typeof setTimeout> | undefined
    let output = ''

    const appendOutput = (chunk: unknown) => {
      if (chunk === undefined || chunk === null) return
      output = (output + String(chunk)).slice(-MAX_OUTPUT_CHARS)
    }
    const onStdoutData = (chunk: unknown) => appendOutput(chunk)
    const onStderrData = (chunk: unknown) => appendOutput(chunk)
    child.stdout?.on('data', onStdoutData)
    child.stderr?.on('data', onStderrData)

    const formatTail = (): string => {
      const text = redactSecrets(output, secrets).trim()
      if (!text) return ''
      const tail = text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-5)
        .join(' | ')
        .slice(-TAIL_MAX_CHARS)
      return tail ? `: ${tail}` : ''
    }

    const cleanup = () => {
      if (pollTimer) clearTimeout(pollTimer)
      pollTimer = undefined
      child.removeListener('error', onError)
      child.removeListener('exit', onExit)
      child.stdout?.removeListener('data', onStdoutData)
      child.stderr?.removeListener('data', onStderrData)
    }

    const succeed = (
      registration: LocalServiceRegistration,
      gateway: OpenCodeGateway,
      probe: OpenCodeProbe
    ) => {
      if (settled) return
      settled = true
      cleanup()
      child.unref?.()
      resolve({ ok: true, endpoint: endpointFrom(registration, gateway, probe), probe })
    }

    const fail = (message: string, killChild = false) => {
      if (settled) return
      settled = true
      cleanup()
      if (killChild && child.exitCode == null) {
        try {
          child.kill('SIGTERM')
        } catch {
          // The process may already be gone.
        }
      }
      resolve({ ok: false, message })
    }

    const onError = (cause: Error) => {
      fail(
        `Could not start OpenCode local service at ${options.binary}: ${cause.message}${formatTail()}`
      )
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return
      if (code === 0 && !signal) return
      fail(
        `OpenCode local service exited before it was ready (${formatExit(code, signal)})${formatTail()}`
      )
    }
    child.once('error', onError)
    child.once('exit', onExit)

    const timeoutMessage = () =>
      `OpenCode local service did not become ready within ${options.startupTimeoutMs}ms${formatTail()}`

    const poll = async (): Promise<void> => {
      if (settled) return
      if (deadline - Date.now() <= 0) {
        fail(timeoutMessage(), true)
        return
      }
      const registration = readLocalServiceRegistration(options.env)
      if (registration) {
        if (registration.password) secrets.add(registration.password)
        const remaining = deadline - Date.now()
        const timeout = Math.max(100, Math.min(1_000, remaining))
        const { gateway, probe } = await probeLocalService(
          registration,
          timeout,
          options.gatewayOptions
        )
        if (settled) return
        if (probe.ok) {
          succeed(registration, gateway, probe)
          return
        }
        if (probe.code === 'auth' || probe.code === 'http') {
          fail(describeProbeFailure(registration, probe), true)
          return
        }
      }
      if (settled) return
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        fail(timeoutMessage(), true)
        return
      }
      // Keep this timer referenced: once the start command exits, nothing else
      // holds the adapter process open while the service comes up.
      pollTimer = setTimeout(
        () => {
          void poll().catch((cause: unknown) => {
            fail(`OpenCode local service check failed: ${errorMessage(cause)}${formatTail()}`, true)
          })
        },
        Math.min(options.pollIntervalMs, remaining)
      )
    }

    void poll().catch((cause: unknown) => {
      fail(`OpenCode local service check failed: ${errorMessage(cause)}${formatTail()}`, true)
    })
  })
}

function endpointFrom(
  registration: LocalServiceRegistration,
  gateway: OpenCodeGateway,
  probe: OpenCodeProbe
): LocalServiceEndpoint {
  return {
    registration,
    url: gateway.activeBackend.url,
    ...(registration.pid !== undefined ? { pid: registration.pid } : {}),
    ...(probe.version !== undefined ? { version: probe.version } : {}),
    gateway,
  }
}

function describeProbeFailure(
  registration: LocalServiceRegistration,
  probe: OpenCodeProbe
): string {
  const detail = probe.message ? `: ${probe.message}` : ''
  return `OpenCode local service at ${registration.url} failed its health check (${probe.code})${detail}`
}

function redactSecrets(text: string, secrets: ReadonlySet<string>): string {
  let redacted = text
    .replace(/server password\s+\S+/gi, 'server password <redacted>')
    .replace(/("password"\s*:\s*")[^"]*(")/gi, '$1<redacted>$2')
  for (const secret of secrets) {
    if (!secret) continue
    redacted = redacted.split(secret).join('<redacted>')
  }
  return redacted
}

function formatExit(code: number | null, signal: NodeJS.Signals | null): string {
  if (code !== null) return `exit ${code}`
  if (signal) return `signal ${signal}`
  return 'unknown exit'
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
