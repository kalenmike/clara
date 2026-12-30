import { execFile, spawnSync } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import { AdapterError, argValue, hasFlag, type AdapterProbe } from '@clara/adapter-runtime'
import { createLogger } from '@clara/logging'
import type { AntigravityConfig } from './config.ts'

const run = promisify(execFile)

const CHECK_TIMEOUT_MS = 6_000
const PROBE_CACHE_MS = 30_000
const TESTED_LINE = '1.6.'

const NOT_FOUND =
  'Antigravity (`agy`) was not found. Install it from https://antigravity.google, or reinstall the adapter with --agy-path <path>.'

export type AntigravityInstallOptions = {
  pair?: string
  /** Reuse the saved connection and skip enrollment. */
  reusePairing?: boolean
  agyPath?: string
  model?: string
  effort?: string
  idleTimeoutMinutes?: number
  maxProcesses?: number
  noService?: boolean
  dryRun?: boolean
}

type Check = { version?: string; acp: boolean; at: number }

const checks = new Map<string, Check>()

/** Locate the user's `agy` binary: an explicit path, `AGY_BIN`, PATH, then the installer's default. */
export function findAgyBinary(
  explicit?: string,
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const configured = explicit?.trim() || env.AGY_BIN?.trim()
  if (configured) return executable(configured) ? configured : undefined
  return [
    ...(env.PATH ?? '').split(delimiter).filter(Boolean),
    join(homedir(), '.local', 'bin'),
    join(homedir(), 'bin'),
  ]
    .map((directory) => join(directory, 'agy'))
    .find(executable)
}

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * The environment of every `agy` process this adapter starts. Any `agy` command
 * can replace the installed binary, so Clara leaves updates to the user.
 */
export function agyEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, AGY_CLI_DISABLE_AUTO_UPDATE: '1' }
}

/** Run one short `agy` command and return its output. */
export async function runAgy(binary: string, args: string[], timeout = 30_000): Promise<string> {
  const { stdout } = await run(binary, args, {
    env: agyEnv(),
    cwd: homedir(),
    timeout,
    maxBuffer: 4 * 1024 * 1024,
  })
  return stdout
}

const CONVERSATION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/**
 * Permanently delete one conversation. `clean` without an ID deletes in bulk,
 * so it never runs with a value that is not a full conversation ID.
 */
export async function deleteConversation(binary: string, id: string): Promise<void> {
  if (!CONVERSATION_ID.test(id)) {
    throw new AdapterError(400, 'invalid_request', 'That is not an Antigravity conversation ID')
  }
  await runAgy(binary, ['conversations', 'clean', '--yes', id])
}

/** The warning for a version outside the tested line. */
export function antigravityVersionWarning(version: string | undefined): string | undefined {
  if (!version || version.startsWith(TESTED_LINE)) return undefined
  return `Antigravity ${version} is outside the tested ${TESTED_LINE}x line; some features may not work`
}

function check(binary: string): Check {
  const cached = checks.get(binary)
  if (cached && Date.now() - cached.at < PROBE_CACHE_MS) return cached
  const version = spawnSync(binary, ['--version'], options()).stdout?.match(
    /\d+\.\d+\.\d+(?:[-+][\w.-]+)?/
  )?.[0]
  const help = version ? spawnSync(binary, ['help', 'acp'], options()) : undefined
  const result: Check = {
    ...(version ? { version } : {}),
    acp: help?.status === 0 && `${help.stdout}${help.stderr}`.includes('Agent Client Protocol'),
    at: Date.now(),
  }
  const warning = antigravityVersionWarning(version)
  if (warning && cached?.version !== version) createLogger('adapter').warn(warning)
  checks.set(binary, result)
  return result
}

function options() {
  return { env: agyEnv(), timeout: CHECK_TIMEOUT_MS, encoding: 'utf8' as const }
}

/** Health checks run every few seconds, so this never starts a session. */
export async function probeAntigravity(config: AntigravityConfig): Promise<AdapterProbe> {
  const started = Date.now()
  const failed = (code: string, status: number, message: string): AdapterProbe => ({
    ok: false,
    code,
    status,
    message,
    latencyMs: Date.now() - started,
  })
  const binary = findAgyBinary(config.agyPath)
  if (!binary) return failed('unconfigured', 503, NOT_FOUND)
  const { version, acp } = check(binary)
  if (!version) return failed('offline', 503, `${binary} did not answer --version`)
  if (!acp) return failed('unsupported', 501, unsupported(binary))
  return { ok: true, version, latencyMs: Date.now() - started, status: 200, code: 'ready' }
}

function unsupported(binary: string): string {
  return `${binary} has no Agent Client Protocol server. Update it with \`agy update\`.`
}

export function parseInstallOptions(args: string[]): AntigravityInstallOptions {
  const value = (name: string) => argValue(args, name)
  return {
    ...(value('--pair') ? { pair: value('--pair') } : {}),
    ...(hasFlag(args, '--reuse-pairing') ? { reusePairing: true } : {}),
    ...(value('--agy-path') ? { agyPath: value('--agy-path') } : {}),
    ...(value('--model') ? { model: value('--model') } : {}),
    ...(value('--effort') ? { effort: value('--effort') } : {}),
    ...positive(args, '--idle-timeout', 'idleTimeoutMinutes'),
    ...positive(args, '--max-processes', 'maxProcesses'),
    noService: hasFlag(args, '--no-service'),
    dryRun: hasFlag(args, '--dry-run'),
  }
}

function positive<K extends string>(args: string[], flag: string, key: K): { [P in K]?: number } {
  const text = argValue(args, flag)
  if (text === undefined) return {}
  const number = Number(text)
  if (!Number.isInteger(number) || number < 1) throw new Error(`${flag} must be a positive number`)
  return { [key]: number } as { [P in K]?: number }
}

export function resolveAntigravityConfig(options: AntigravityInstallOptions): AntigravityConfig {
  const binary = findAgyBinary(options.agyPath)
  if (!binary) throw new Error(NOT_FOUND)
  if (!check(binary).acp) throw new Error(unsupported(binary))
  return {
    agyPath: binary,
    ...(options.model ? { model: options.model } : {}),
    ...(options.effort ? { effort: options.effort } : {}),
    ...(options.idleTimeoutMinutes ? { idleTimeoutMinutes: options.idleTimeoutMinutes } : {}),
    ...(options.maxProcesses ? { maxProcesses: options.maxProcesses } : {}),
  }
}
