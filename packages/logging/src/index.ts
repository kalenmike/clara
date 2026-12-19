export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogEntry {
  at: Date
  level: LogLevel
  scope: string
  message: string
  detail?: string
}

/** Receives one formatted log line and its structured entry. */
export type LogWriter = (line: string, entry: LogEntry) => void

export interface LoggerOptions {
  level?: LogLevel
  clock?: () => Date
  writer?: LogWriter
}

export interface Logger {
  readonly scope: string
  readonly level: LogLevel
  debug(message: string, detail?: unknown): void
  info(message: string, detail?: unknown): void
  warn(message: string, detail?: unknown): void
  error(message: string, detail?: unknown): void
}

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

export function isLogLevel(value: string): value is LogLevel {
  return value === 'debug' || value === 'info' || value === 'warn' || value === 'error'
}

export function resolveLogLevel(env: NodeJS.ProcessEnv = process.env): LogLevel {
  const configured = env.CLARA_LOG_LEVEL?.trim().toLowerCase()
  if (configured && isLogLevel(configured)) return configured
  if (env.CLARA_ADAPTER_DEBUG === '1' || env.CLARA_LOG_DEBUG === '1') return 'debug'
  return 'info'
}

export function formatLogEntry(entry: LogEntry): string {
  const level = entry.level.toUpperCase().padEnd(5)
  const detail = entry.detail === undefined ? '' : `: ${entry.detail}`
  return `${entry.at.toISOString()} ${level} [${entry.scope}] ${entry.message}${detail}`
}

export function formatLogDetail(detail: unknown): string | undefined {
  if (detail === undefined) return undefined
  return detail instanceof Error ? detail.message : String(detail)
}

export function createLogger(scope: string, options: LoggerOptions = {}): Logger {
  const name = scope.trim() || 'clara'
  const threshold = options.level ?? resolveLogLevel()
  const clock = options.clock ?? (() => new Date())
  const writer = options.writer ?? writeToProcess

  const emit = (level: LogLevel, message: string, detail?: unknown): void => {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[threshold]) return
    const formattedDetail = formatLogDetail(detail)
    const entry: LogEntry = {
      at: clock(),
      level,
      scope: name,
      message,
      ...(formattedDetail === undefined ? {} : { detail: formattedDetail }),
    }
    writer(formatLogEntry(entry), entry)
  }

  return {
    scope: name,
    level: threshold,
    debug: (message, detail) => emit('debug', message, detail),
    info: (message, detail) => emit('info', message, detail),
    warn: (message, detail) => emit('warn', message, detail),
    error: (message, detail) => emit('error', message, detail),
  }
}

function writeToProcess(line: string, entry: LogEntry): void {
  const stream = entry.level === 'warn' || entry.level === 'error' ? process.stderr : process.stdout
  stream.write(`${line}\n`)
}
