import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  claraHostAdapterActionSchema,
  claraInterfaceMutationRequestSchema,
  claraRunnerReportSchema,
  claraServicesResponseSchema,
  type ClaraHostAdapterAction,
  type ClaraHostAdapterActionResponse,
  type ClaraInterfaceAction,
  type ClaraInterfaceKind,
  type ClaraInterfaceMutationRequest,
  type ClaraInterfaceMutationResponse,
  type ClaraInterfacesResponse,
  type ClaraInterfaceStatus,
  type ClaraRunnerAction,
  type ClaraRunnerLogsResponse,
  type ClaraRunnerReport,
  type ClaraServiceAction,
  type ClaraServiceLogsResponse,
  type ClaraServicesResponse,
  type ClaraServiceSnapshot,
} from '@clara/api-contract'
import { readLogTail } from '@clara/logging/tail'
import type { AdapterLifecycleService } from '../harness/lifecycle-service.ts'

const DEFAULT_TIMEOUT_MS = 30_000
const MUTATION_TIMEOUT_MS = 5 * 60_000
const MAX_OUTPUT_BYTES = 256 * 1024
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
const DEFAULT_LOG_LINES = 200
const MAX_LOG_LINES = 500
const ADAPTER_KIND_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/

export type HostCommandResult = {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut?: boolean
  error?: string
}

export type HostCommandRunner = (
  args: readonly string[],
  options: { timeoutMs: number; env: NodeJS.ProcessEnv }
) => Promise<HostCommandResult>

type HostActionError = {
  status: number
  code: string
  message: string
}

export class HostActionFailure extends Error implements HostActionError {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HostActionFailure'
    this.status = status
    this.code = code
  }
}

export type HostActionServiceOptions = {
  configDir: string
  dataDir: string
  env?: NodeJS.ProcessEnv
  /** Test seam: inject a fake command runner. */
  runner?: HostCommandRunner
  /** Test seam: override the CLI executable resolution. */
  command?: string
  log?: (message: string, detail?: unknown) => void
}

/**
 * Executes allowlisted host-local CLI operations for the hub API. The panel
 * never spawns processes; the hub runs `clara` with fixed argument vectors and
 * parses structured output. `CLARA_HOST_ACTION_LOCAL=1` prevents a delegated
 * CLI command from calling back into the hub API.
 */
export class HostActionService {
  /** Set when adapter lifecycle is available to the host routes. */
  adapterLifecycle?: AdapterLifecycleService
  private readonly options: HostActionServiceOptions
  private readonly env: NodeJS.ProcessEnv
  private readonly run: HostCommandRunner

  constructor(options: HostActionServiceOptions) {
    this.options = options
    this.env = {
      ...process.env,
      ...options.env,
      CLARA_CONFIG_DIR: options.configDir,
      CLARA_DATA_DIR: options.dataDir,
      CLARA_HOST_ACTION_LOCAL: '1',
    }
    const command = resolveCliCommand(options.command ?? this.env.CLARA_CLI_COMMAND)
    this.run = options.runner ?? ((args, runOptions) => defaultRunner(command, args, runOptions))
  }

  async services(): Promise<ClaraServicesResponse> {
    const result = await this.runJson(
      ['services', 'status', '--json'],
      DEFAULT_TIMEOUT_MS,
      'read services'
    )
    const parsed = claraServicesResponseSchema.safeParse(result)
    if (!parsed.success) {
      throw new HostActionFailure(
        502,
        'host_action_invalid',
        'The service status output was not in the expected format.'
      )
    }
    return parsed.data
  }

  async serviceAction(
    name: Exclude<ClaraServiceSnapshot['name'], 'hub'>,
    action: ClaraServiceAction
  ): Promise<ClaraServicesResponse> {
    await this.runMutation(['services', name, action], MUTATION_TIMEOUT_MS, `${action} ${name}`)
    return this.services()
  }

  serviceLogs(name: ClaraServiceSnapshot['name'], tail?: number): ClaraServiceLogsResponse {
    const lines = normalizeTail(tail)
    const path = join(this.options.dataDir, 'logs', `${name}.log`)
    const read = readLogTail(path, lines)
    if (!read.exists) {
      throw new HostActionFailure(404, 'service_log_not_found', `No log exists yet for ${name}.`)
    }
    return { name, path, lines: read.lines, truncated: read.truncated }
  }

  interfaces(): ClaraInterfacesResponse {
    return {
      interfaces: [desktopStatus(this.options.configDir), tuiStatus(this.options.configDir)],
    }
  }

  async interfaceAction(
    kind: ClaraInterfaceKind,
    action: ClaraInterfaceAction,
    input: ClaraInterfaceMutationRequest
  ): Promise<ClaraInterfaceMutationResponse> {
    const parsed = claraInterfaceMutationRequestSchema.safeParse(input)
    if (!parsed.success) {
      throw new HostActionFailure(400, 'invalid_body', 'The interface request is invalid.')
    }
    const args = interfaceArgs(kind, action, parsed.data)
    await this.runMutation(args, MUTATION_TIMEOUT_MS, `${action} ${kind}`)
    return { kind, action, interfaces: this.interfaces().interfaces }
  }

  async adapterAction(
    kind: string,
    action: ClaraHostAdapterAction
  ): Promise<ClaraHostAdapterActionResponse> {
    if (!isHostAdapterKind(kind)) {
      throw new HostActionFailure(400, 'invalid_kind', 'The adapter kind is invalid.')
    }
    const parsedAction = claraHostAdapterActionSchema.safeParse(action)
    if (!parsedAction.success) {
      throw new HostActionFailure(400, 'bad_request', 'The adapter action must be start or stop.')
    }
    await this.runMutation(
      ['adapters', kind, parsedAction.data],
      MUTATION_TIMEOUT_MS,
      `${parsedAction.data} ${kind}`,
      { ...this.env, CLARA_ADAPTER_ACTION_DIRECT: '1' }
    )
    return { ok: true }
  }

  async runner(workspace?: string): Promise<ClaraRunnerReport> {
    const args = ['runners', 'status', '--json']
    if (workspace) args.push('--workspace', workspace)
    const result = await this.runJson(args, DEFAULT_TIMEOUT_MS, 'read runners')
    const parsed = claraRunnerReportSchema.safeParse(result)
    if (!parsed.success) {
      throw new HostActionFailure(
        502,
        'host_action_invalid',
        'The runner status output was not in the expected format.'
      )
    }
    return parsed.data
  }

  async runnerAction(action: ClaraRunnerAction, workspace?: string): Promise<ClaraRunnerReport> {
    const args = ['runners', action]
    if (workspace) args.push('--workspace', workspace)
    await this.runMutation(args, MUTATION_TIMEOUT_MS, `${action} the runner`)
    return this.runner()
  }

  runnerLogs(tail?: number): ClaraRunnerLogsResponse {
    const lines = normalizeTail(tail)
    const path = join(this.options.dataDir, 'runner-managed', 'runner.log')
    const read = readLogTail(path, lines)
    if (!read.exists) {
      throw new HostActionFailure(404, 'runner_log_not_found', 'No runner log exists yet.')
    }
    return { path, lines: read.lines, truncated: read.truncated }
  }

  private async runJson(
    args: readonly string[],
    timeoutMs: number,
    label: string
  ): Promise<unknown> {
    const result = await this.runAllowed(args, timeoutMs)
    if (result.error || result.code !== 0) {
      throw commandFailure(label, result)
    }
    try {
      return JSON.parse(result.stdout) as unknown
    } catch {
      throw new HostActionFailure(
        502,
        'host_action_invalid',
        `The CLI could not ${label}: its response was not JSON.`
      )
    }
  }

  private async runMutation(
    args: readonly string[],
    timeoutMs: number,
    label: string,
    env: NodeJS.ProcessEnv = this.env
  ): Promise<void> {
    const result = await this.runAllowed(args, timeoutMs, env)
    if (result.error || result.code !== 0) {
      throw commandFailure(label, result)
    }
  }

  private async runAllowed(
    args: readonly string[],
    timeoutMs: number,
    env: NodeJS.ProcessEnv = this.env
  ): Promise<HostCommandResult> {
    const command = resolveCliCommand(this.options.command ?? this.env.CLARA_CLI_COMMAND)
    if (!command) {
      throw new HostActionFailure(
        503,
        'host_command_unavailable',
        'The clara command is not available on the hub host. Run the command from a terminal.'
      )
    }
    const result = await this.run(args, {
      timeoutMs,
      env,
    })
    if (result.error && /ENOENT/i.test(result.error)) {
      throw new HostActionFailure(
        503,
        'host_command_unavailable',
        'The clara command is not available on the hub host. Run the command from a terminal.'
      )
    }
    return result
  }
}

export function isHostActionFailure(cause: unknown): cause is HostActionFailure {
  return cause instanceof HostActionFailure
}

export function isHostAdapterKind(value: string): boolean {
  return ADAPTER_KIND_PATTERN.test(value)
}

function commandFailure(label: string, result: HostCommandResult): HostActionFailure {
  if (result.timedOut) {
    return new HostActionFailure(
      504,
      'host_action_timeout',
      `The CLI timed out waiting to ${label}.`
    )
  }
  const detail = cleanError(result.stderr || result.stdout || result.error || '')
  return new HostActionFailure(502, 'host_action_failed', detail || `The CLI could not ${label}.`)
}

function cleanError(value: string): string {
  const lines = value
    .split(/\r?\n/)
    .map((line) => line.replace(ANSI_ESCAPE, '').trim())
    .filter(Boolean)
  const last = lines.at(-1) ?? ''
  return last.replace(/^error:\s*/i, '').slice(0, 500)
}

/** The `clara` command for this hub: itself when packaged, else the one on PATH. */
export function resolveCliCommand(override: string | undefined): string {
  const configured = override?.trim()
  if (configured) return configured
  const executable = basename(process.execPath).replace(/\.exe$/i, '')
  if (executable === 'clara' || executable === 'clara-cli') return process.execPath
  return 'clara'
}

function defaultRunner(
  command: string | undefined,
  args: readonly string[],
  options: { timeoutMs: number; env: NodeJS.ProcessEnv }
): Promise<HostCommandResult> {
  return new Promise((resolvePromise) => {
    if (!command) {
      resolvePromise({ code: null, signal: null, stdout: '', stderr: '', error: 'ENOENT' })
      return
    }
    const child = spawn(command, args, {
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false
    const finish = (result: HostCommandResult) => {
      if (settled) return
      settled = true
      resolvePromise(result)
    }
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 1_000).unref?.()
    }, options.timeoutMs)
    timer.unref?.()
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES)
        stdout += chunk.toString('utf8').slice(0, MAX_OUTPUT_BYTES - stdout.length)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES)
        stderr += chunk.toString('utf8').slice(0, MAX_OUTPUT_BYTES - stderr.length)
    })
    child.on('error', (cause: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      finish({
        code: null,
        signal: null,
        stdout,
        stderr,
        ...(cause.code ? { error: cause.code } : { error: cause.message }),
      })
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      finish({ code, signal, stdout, stderr, ...(timedOut ? { timedOut: true } : {}) })
    })
  })
}

function normalizeTail(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LOG_LINES
  if (!Number.isInteger(value) || value < 1 || value > MAX_LOG_LINES) {
    throw new HostActionFailure(
      400,
      'invalid_query',
      `The tail must be between 1 and ${MAX_LOG_LINES}.`
    )
  }
  return value
}

function interfaceArgs(
  kind: ClaraInterfaceKind,
  action: ClaraInterfaceAction,
  input: ClaraInterfaceMutationRequest
): string[] {
  const args = ['interfaces', kind, action]
  if (action === 'uninstall') {
    if (
      input.version ||
      input.target ||
      input.binDir ||
      input.optional ||
      input.registryId ||
      input.baseUrl
    ) {
      throw new HostActionFailure(
        400,
        'invalid_body',
        'Uninstall accepts only the optional purge flag.'
      )
    }
    if (input.purge) args.push('--purge')
    return args
  }
  if (input.purge) {
    throw new HostActionFailure(400, 'invalid_body', '--purge is only valid with uninstall.')
  }
  if (action === 'install') {
    if (input.registryId && input.baseUrl) {
      throw new HostActionFailure(
        400,
        'invalid_body',
        '--registry and --base-url cannot be combined.'
      )
    }
    if (input.registryId) args.push('--registry', input.registryId)
    if (input.baseUrl) args.push('--base-url', input.baseUrl)
    if (input.version) args.push('--version', input.version)
    if (input.target) args.push('--target', input.target)
    if (input.binDir) args.push('--bin-dir', input.binDir)
    if (input.optional) args.push('--optional')
    return args
  }
  if (input.version) {
    throw new HostActionFailure(
      400,
      'invalid_body',
      'Upgrade installs the latest published version; use install --version to pin one.'
    )
  }
  if (input.target || input.optional) {
    throw new HostActionFailure(400, 'invalid_body', 'Upgrade does not accept target or optional.')
  }
  if (input.registryId && input.baseUrl) {
    throw new HostActionFailure(
      400,
      'invalid_body',
      '--registry and --base-url cannot be combined.'
    )
  }
  if (input.registryId) args.push('--registry', input.registryId)
  if (input.baseUrl) args.push('--base-url', input.baseUrl)
  if (input.binDir) args.push('--bin-dir', input.binDir)
  return args
}

type StoredDesktop = {
  schemaVersion?: number
  version?: unknown
  platform?: unknown
  path?: unknown
  installedAt?: unknown
  registryId?: unknown
  registryUrl?: unknown
}

type StoredTui = StoredDesktop & { link?: unknown }

function readJsonFile(path: string): unknown {
  try {
    if (!existsSync(path)) return undefined
    return JSON.parse(readFile(path)) as unknown
  } catch {
    return undefined
  }
}

function readFile(path: string): string {
  const data = Buffer.alloc(statSync(path).size)
  const fd = openSync(path, 'r')
  try {
    readSync(fd, data, 0, data.length, 0)
  } finally {
    closeSync(fd)
  }
  return data.toString('utf8')
}

function desktopStatus(configDir: string): ClaraInterfaceStatus {
  const value = readJsonFile(join(configDir, 'desktop.json')) as StoredDesktop | undefined
  if (!value || value.schemaVersion !== 1 || typeof value.version !== 'string') {
    return { kind: 'desktop', installed: false }
  }
  return {
    kind: 'desktop',
    installed: true,
    version: value.version,
    ...(typeof value.platform === 'string' ? { platform: value.platform } : {}),
    ...(typeof value.path === 'string' ? { path: value.path } : {}),
    ...(typeof value.installedAt === 'string' ? { installedAt: value.installedAt } : {}),
    ...(typeof value.registryId === 'string' ? { registryId: value.registryId } : {}),
    ...(typeof value.registryUrl === 'string' ? { registryUrl: value.registryUrl } : {}),
  }
}

function tuiStatus(configDir: string): ClaraInterfaceStatus {
  const value = readJsonFile(join(configDir, 'tui.json')) as StoredTui | undefined
  if (!value || value.schemaVersion !== 1 || typeof value.version !== 'string') {
    return { kind: 'tui', installed: false }
  }
  return {
    kind: 'tui',
    installed: true,
    version: value.version,
    ...(typeof value.platform === 'string' ? { platform: value.platform } : {}),
    ...(typeof value.path === 'string' ? { path: value.path } : {}),
    ...(typeof value.link === 'string' ? { link: value.link } : {}),
    ...(typeof value.installedAt === 'string' ? { installedAt: value.installedAt } : {}),
    ...(typeof value.registryId === 'string' ? { registryId: value.registryId } : {}),
    ...(typeof value.registryUrl === 'string' ? { registryUrl: value.registryUrl } : {}),
  }
}
