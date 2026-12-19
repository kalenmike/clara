import { describe, expect, it } from 'vitest'
import {
  createLogger,
  formatLogEntry,
  resolveLogLevel,
  type LogEntry,
  type LogLevel,
} from '../src/index.ts'

const FIXED_TIME = new Date('2026-12-19T14:22:08.431Z')

function capture(level?: LogLevel): {
  lines: string[]
  entries: LogEntry[]
  write: ReturnType<typeof createLogger>
} {
  const lines: string[] = []
  const entries: LogEntry[] = []
  const logger = createLogger('hub', {
    ...(level ? { level } : {}),
    clock: () => FIXED_TIME,
    writer: (line, entry) => {
      lines.push(line)
      entries.push(entry)
    },
  })
  return { lines, entries, write: logger }
}

describe('logging', () => {
  it('formats timestamped, leveled, scoped lines', () => {
    expect(
      formatLogEntry({
        at: FIXED_TIME,
        level: 'info',
        scope: 'hub',
        message: 'paired harnesses: 5 (1 online)',
      })
    ).toBe('2026-12-19T14:22:08.431Z INFO  [hub] paired harnesses: 5 (1 online)')
  })

  it('appends error and detail messages', () => {
    const { lines, entries, write } = capture()
    write.error(
      'could not read messages for thread ses_1',
      new Error('The harness adapter is offline')
    )
    write.warn('retrying', 3)
    expect(lines).toEqual([
      '2026-12-19T14:22:08.431Z ERROR [hub] could not read messages for thread ses_1: The harness adapter is offline',
      '2026-12-19T14:22:08.431Z WARN  [hub] retrying: 3',
    ])
    expect(entries[0]?.detail).toBe('The harness adapter is offline')
  })

  it('filters messages below the configured level', () => {
    const { lines, write } = capture('warn')
    write.debug('hidden debug')
    write.info('hidden info')
    write.warn('shown warning')
    write.error('shown error')
    expect(lines.map((line) => line.split(' ')[1])).toEqual(['WARN', 'ERROR'])
  })

  it('routes debug from the legacy adapter debug variable', () => {
    expect(resolveLogLevel({ CLARA_ADAPTER_DEBUG: '1' })).toBe('debug')
    expect(resolveLogLevel({ CLARA_LOG_DEBUG: '1' })).toBe('debug')
    expect(resolveLogLevel({ CLARA_LOG_LEVEL: 'ERROR' })).toBe('error')
    expect(resolveLogLevel({ CLARA_LOG_LEVEL: 'not-a-level' })).toBe('info')
    expect(resolveLogLevel({})).toBe('info')
  })
})
