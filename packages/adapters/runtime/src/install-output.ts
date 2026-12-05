import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { AdapterPaths, ServiceResult } from './types.ts'

const LOG_LIMIT_BYTES = 256 * 1024
const LOG_KEEP_BYTES = 128 * 1024

type InstallOutputMode = 'summary' | 'verbose' | 'quiet'

/** Collects install actions for the log and prints the user-facing summary. */
export type InstallReporter = {
  readonly logPath: string
  action(lines: string | readonly string[]): void
  warning(lines: string | readonly string[]): void
  summary(lines: string | readonly string[]): void
  flush(options?: { failed?: boolean }): void
}

export type InstallReporterInput = {
  label: string
  version: string
  paths: AdapterPaths
  args: readonly string[]
}

/** The full install trace, written beside the adapter's runtime log. */
export function installLogPath(paths: AdapterPaths): string {
  return join(paths.dataDir, 'install.log')
}

export function createInstallReporter(input: InstallReporterInput): InstallReporter {
  const mode = outputMode(input.args)
  const dryRun = hasFlag(input.args, '--dry-run')
  const help = hasFlag(input.args, '--help') || hasFlag(input.args, '-h')
  const actions: string[] = []
  const warnings: string[] = []
  const summary: string[] = []
  const logPath = installLogPath(input.paths)
  let flushed = false

  return {
    logPath,
    action(lines) {
      actions.push(...normalize(lines))
    },
    warning(lines) {
      warnings.push(...normalize(lines))
    },
    summary(lines) {
      summary.push(...normalize(lines))
    },
    flush({ failed = false } = {}) {
      if (flushed) return
      flushed = true
      if (help) return

      const wroteLog = !dryRun && (actions.length > 0 || warnings.length > 0)
      if (wroteLog) writeInstallLog(logPath, input, actions, warnings)

      if (mode === 'quiet') {
        printWarnings(warnings)
        printDetails(logPath, wroteLog)
        return
      }

      if (mode === 'verbose' || dryRun) {
        if (!failed) printHeader(input)
        for (const action of actions) console.log(dim(`  • ${action}`))
        printWarnings(warnings)
        printDetails(logPath, wroteLog)
        return
      }

      if (!failed) {
        printHeader(input)
        const lines = summary.length > 0 ? summary : ['Installed']
        for (const line of lines) console.log(`${green('✓')} ${line}`)
      }
      printWarnings(warnings)
      printDetails(logPath, wroteLog)
    },
  }
}

/** A short line for the install summary. */
export function describePairing(reused: boolean): string {
  return reused ? 'Reused the existing pairing' : 'Paired with the hub'
}

/** A short line for a service that was installed or started. */
export function describeService(result: ServiceResult): string | undefined {
  if (result.service === 'systemd') return 'Installed the systemd user service'
  if (result.service === 'launchd') return 'Installed the launch agent'
  if (result.service === 'process') return 'Started the adapter in the background'
  return undefined
}

function outputMode(args: readonly string[]): InstallOutputMode {
  if (hasFlag(args, '--quiet') || hasFlag(args, '-q')) return 'quiet'
  if (hasFlag(args, '--verbose') || hasFlag(args, '-v') || hasFlag(args, '--dry-run')) {
    return 'verbose'
  }
  return 'summary'
}

function hasFlag(args: readonly string[], flag: string): boolean {
  return args.includes(flag)
}

function normalize(lines: string | readonly string[]): string[] {
  return (typeof lines === 'string' ? [lines] : [...lines]).filter((line) => line.trim() !== '')
}

function writeInstallLog(
  path: string,
  input: InstallReporterInput,
  actions: readonly string[],
  warnings: readonly string[]
): void {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    trimLog(path)
    const lines = [
      `[${new Date().toISOString()}] ${input.label} adapter ${input.version}`,
      ...actions.map((action) => `  ${action}`),
      ...warnings.map((warning) => `  warn ${warning}`),
      '',
    ]
    appendFileSync(path, `${lines.join('\n')}\n`, { mode: 0o600 })
  } catch (cause) {
    console.error(`warn could not write ${path}: ${message(cause)}`)
  }
}

function trimLog(path: string): void {
  if (!existsSync(path) || statSync(path).size <= LOG_LIMIT_BYTES) return
  const bytes = readFileSync(path)
  const tail = bytes.subarray(Math.max(0, bytes.length - LOG_KEEP_BYTES))
  writeFileSync(path, tail, { mode: 0o600 })
}

function printHeader(input: InstallReporterInput): void {
  console.log(`\nClara ${input.label} adapter ${input.version}`)
}

function printWarnings(warnings: readonly string[]): void {
  for (const warning of warnings) console.error(`${yellow('!')} ${warning}`)
}

function printDetails(path: string, wroteLog: boolean): void {
  if (wroteLog) console.log(dim(`  Details: ${path}`))
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function useColor(): boolean {
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false
  if (process.env.FORCE_COLOR === '0') return false
  if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== '') return true
  if (process.env.TERM === 'dumb') return false
  return Boolean(process.stdout.isTTY)
}

function paint(open: string, close: string): (text: string) => string {
  return (text) => (useColor() ? `\u001b[${open}m${text}\u001b[${close}m` : text)
}

const green = paint('32', '39')
const yellow = paint('33', '39')
const dim = paint('2', '22')
