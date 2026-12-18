import { existsSync } from 'node:fs'
import { readAdapterConfig } from './config.ts'
import {
  adapterProcessStatus,
  adapterServiceActive,
  adapterServiceKind,
  startAdapterProcess,
  startAdapterService,
  stopAdapter,
  tailAdapterLog,
  type AdapterServiceInput,
  type AdapterServiceKind,
} from './service.ts'
import type { AdapterPaths, AdapterProcessStatus, ServiceResult } from './types.ts'

export const ADAPTER_SERVICE_LOG_DEFAULT_TAIL = 100
export const ADAPTER_SERVICE_LOG_MAX_TAIL = 500
export const ADAPTER_SERVICE_LOG_MAX_BYTES = 64 * 1024

export type AdapterServiceName = AdapterServiceKind | 'process'

export type AdapterServiceStatusReport = {
  kind: string
  running: boolean
  service: AdapterServiceName
  pid?: number
}

export type AdapterServiceCommandReport = AdapterServiceStatusReport & {
  error?: string
}

export type AdapterServiceLogsReport = {
  kind: string
  lines: string[]
  error?: string
}

export type AdapterServiceCommandOptions = {
  name: string
  label: string
  /** Entry used to start a background process when no user service is installed. */
  entry: string
  paths: AdapterPaths
}

/** Operations the service command needs; tests override this seam. */
export type AdapterServiceCommandDeps = {
  readConfig: (paths: AdapterPaths) => unknown
  serviceKind: (name: string) => AdapterServiceKind
  serviceActive: (name: string) => boolean
  startService: (name: string) => boolean
  processStatus: (paths: AdapterPaths) => AdapterProcessStatus
  startProcess: (input: AdapterServiceInput) => ServiceResult
  stop: (name: string, paths: AdapterPaths) => string[]
  readLog: (paths: AdapterPaths, lines: number) => string
  logExists: (paths: AdapterPaths) => boolean
}

const DEFAULT_DEPS: AdapterServiceCommandDeps = {
  readConfig: (paths) => readAdapterConfig(paths),
  serviceKind: adapterServiceKind,
  serviceActive: adapterServiceActive,
  startService: startAdapterService,
  processStatus: adapterProcessStatus,
  startProcess: startAdapterProcess,
  stop: stopAdapter,
  readLog: tailAdapterLog,
  logExists: (paths) => existsSync(paths.logPath),
}

/**
 * `clara-adapter-<kind> service <status|start|stop|logs>` reports and controls
 * the installed adapter user service or its background process. The hub runs
 * this fixed command over SSH to supervise remote adapters.
 */
export function serviceCommand(
  options: AdapterServiceCommandOptions,
  args: string[],
  overrides: Partial<AdapterServiceCommandDeps> = {}
): void {
  const deps: AdapterServiceCommandDeps = { ...DEFAULT_DEPS, ...overrides }
  const [sub = 'status', ...rest] = args
  if (sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(serviceHelp(options.name))
    return
  }
  if (sub === 'status') {
    printServiceStatus(options, rest, deps)
    return
  }
  if (sub === 'start') {
    startService(options, rest, deps)
    return
  }
  if (sub === 'stop') {
    stopService(options, rest, deps)
    return
  }
  if (sub === 'logs') {
    printServiceLogs(options, rest, deps)
    return
  }
  throw new Error(
    `unknown service command: ${sub} (try \`clara-adapter-${options.name} service help\`)`
  )
}

function collectStatus(
  options: AdapterServiceCommandOptions,
  deps: AdapterServiceCommandDeps
): AdapterServiceStatusReport {
  const installed = deps.serviceKind(options.name)
  const active = installed !== 'none' && deps.serviceActive(options.name)
  const processStatus = deps.processStatus(options.paths)
  const running = active || processStatus.running
  const service: AdapterServiceName =
    installed !== 'none' ? installed : processStatus.running ? 'process' : 'none'
  const pid = processStatus.running ? processStatus.pid : undefined
  return {
    kind: options.name,
    running,
    service,
    ...(pid !== undefined ? { pid } : {}),
  }
}

function printServiceStatus(
  options: AdapterServiceCommandOptions,
  args: string[],
  deps: AdapterServiceCommandDeps
): void {
  const { json } = parseActionArgs(args, statusUsage(options.name))
  const report = collectStatus(options, deps)
  if (json) console.log(JSON.stringify(report, null, 2))
  else printStatusLines(report)
}

function startService(
  options: AdapterServiceCommandOptions,
  args: string[],
  deps: AdapterServiceCommandDeps
): void {
  const { json } = parseActionArgs(args, startUsage(options.name))
  const actions: string[] = []
  let error: string | undefined
  let warning: string | undefined

  if (!deps.readConfig(options.paths)) {
    error = 'Adapter is not configured. Install or pair it first.'
  } else {
    const installed = deps.serviceKind(options.name)
    if (installed !== 'none' && deps.serviceActive(options.name)) {
      actions.push(`adapter service is already running (${installed})`)
    } else if (installed !== 'none') {
      const started = deps.startService(options.name)
      actions.push(
        started ? `start ${installed} service` : `could not start the ${installed} service`
      )
      if (!started) error = `Could not start the ${installed} service.`
    } else {
      const result = deps.startProcess({
        name: options.name,
        label: options.label,
        entry: options.entry,
        paths: options.paths,
      })
      actions.push(...result.actions)
      if (result.warning) warning = result.warning
    }
  }

  const status = collectStatus(options, deps)
  if (!error && !status.running) error = warning ?? 'The adapter did not start.'
  if (status.running && warning) actions.push(warning)
  const report: AdapterServiceCommandReport = {
    ...status,
    ...(error ? { error } : {}),
  }
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  for (const action of actions) console.log(action)
  printStatusLines(report, report.error)
}

function stopService(
  options: AdapterServiceCommandOptions,
  args: string[],
  deps: AdapterServiceCommandDeps
): void {
  const { json } = parseActionArgs(args, stopUsage(options.name))
  const actions = deps.stop(options.name, options.paths)
  const status = collectStatus(options, deps)
  const report: AdapterServiceCommandReport = {
    ...status,
    ...(status.running ? { error: 'The adapter is still running.' } : {}),
  }
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  for (const action of actions) console.log(action)
  printStatusLines(report, report.error)
}

function printServiceLogs(
  options: AdapterServiceCommandOptions,
  args: string[],
  deps: AdapterServiceCommandDeps
): void {
  const { tail, json } = parseLogsArgs(args, options.name)
  const lines: string[] = []
  let error: string | undefined

  if (!deps.logExists(options.paths)) {
    error = 'No adapter log yet.'
  } else {
    try {
      const text = deps.readLog(options.paths, tail)
      lines.push(...boundLogLines(text, tail, ADAPTER_SERVICE_LOG_MAX_BYTES))
    } catch {
      error = 'Could not read the adapter log.'
    }
  }

  const report: AdapterServiceLogsReport = {
    kind: options.name,
    lines,
    ...(error ? { error } : {}),
  }
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  if (error) {
    console.log(error)
    return
  }
  for (const line of lines) console.log(line)
}

function printStatusLines(report: AdapterServiceStatusReport, error?: string): void {
  console.log(`adapter:  ${report.kind}`)
  console.log(`service:  ${report.service} (${report.running ? 'running' : 'stopped'})`)
  if (report.pid !== undefined) console.log(`pid:      ${report.pid}`)
  if (error) console.log(`error:    ${error}`)
}

function parseActionArgs(args: string[], usage: string): { json: boolean } {
  let json = false
  for (const arg of args) {
    if (arg === '--json') {
      json = true
      continue
    }
    throw new Error(usage)
  }
  return { json }
}

function parseLogsArgs(args: string[], name: string): { tail: number; json: boolean } {
  let tail = ADAPTER_SERVICE_LOG_DEFAULT_TAIL
  let json = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--json') {
      json = true
      continue
    }
    let raw: string | undefined
    if (arg === '--tail') {
      raw = args[++index]
      if (raw === undefined) throw new Error('--tail needs a number')
    } else if (arg.startsWith('--tail=')) {
      raw = arg.slice('--tail='.length)
    } else {
      throw new Error(logsUsage(name))
    }
    if (!raw || !/^[1-9]\d*$/.test(raw)) throw new Error('--tail needs a positive integer')
    tail = Math.min(Number.parseInt(raw, 10), ADAPTER_SERVICE_LOG_MAX_TAIL)
  }
  return { tail, json }
}

function boundLogLines(text: string, maxLines: number, maxBytes: number): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trimEnd()
  if (!normalized) return []
  const selected = normalized.split('\n').slice(-maxLines)
  const kept: string[] = []
  let bytes = 0
  for (let index = selected.length - 1; index >= 0; index--) {
    const line = selected[index] ?? ''
    const separator = kept.length > 0 ? 1 : 0
    const size = Buffer.byteLength(line, 'utf8') + separator
    if (bytes + size > maxBytes) {
      if (kept.length === 0) kept.unshift(clipUtf8(line, maxBytes))
      break
    }
    kept.unshift(line)
    bytes += size
  }
  return kept
}

function clipUtf8(value: string, maxBytes: number): string {
  const buffer = Buffer.from(value, 'utf8')
  if (buffer.byteLength <= maxBytes) return value
  const clipped = buffer.subarray(0, maxBytes).toString('utf8')
  return clipped.endsWith('\uFFFD') ? clipped.slice(0, -1) : clipped
}

function serviceHelp(name: string): string {
  return `Adapter service control for the ${name} adapter

Usage:
  clara-adapter-${name} service status [--json]
  clara-adapter-${name} service start [--json]
  clara-adapter-${name} service stop [--json]
  clara-adapter-${name} service logs [--tail <lines>] [--json]

Status, start, and stop manage the installed user service or the adapter's
background process. Logs show the recent adapter log tail, 100 lines by
default and capped at ${ADAPTER_SERVICE_LOG_MAX_TAIL} lines.`
}

function statusUsage(name: string): string {
  return `usage: clara-adapter-${name} service status [--json]`
}

function startUsage(name: string): string {
  return `usage: clara-adapter-${name} service start [--json]`
}

function stopUsage(name: string): string {
  return `usage: clara-adapter-${name} service stop [--json]`
}

function logsUsage(name: string): string {
  return `usage: clara-adapter-${name} service logs [--tail <lines>] [--json]`
}
