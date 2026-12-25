import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPaths } from '../src/paths.ts'
import type { ServiceName } from '../src/ports.ts'
import { followLogs, formatFollowedLogLine, isStandardLogLine } from '../src/service/logs.ts'

const roots: string[] = []

function tempPaths(): ClaraPaths {
  const dataDir = mkdtempSync(join(tmpdir(), 'clara-service-logs-'))
  roots.push(dataDir)
  mkdirSync(join(dataDir, 'logs'), { recursive: true })
  return {
    configDir: dataDir,
    dataDir,
    cacheDir: dataDir,
    logDir: join(dataDir, 'logs'),
    stateFile: join(dataDir, 'services.json'),
    supervisorPidFile: join(dataDir, 'supervisor.pid'),
    stopRequestFile: join(dataDir, 'stop.request'),
    controlRequestFile: join(dataDir, 'control.request'),
    controlResultFile: join(dataDir, 'control.result'),
  }
}

const previousNoColor = process.env.NO_COLOR

beforeEach(() => {
  process.env.NO_COLOR = '1'
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (previousNoColor === undefined) delete process.env.NO_COLOR
  else process.env.NO_COLOR = previousNoColor
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('standard log line detection', () => {
  it('recognizes standardized timestamped lines at every level', () => {
    expect(
      isStandardLogLine('2026-12-19T14:22:08.431Z INFO  [hub] paired harnesses: 5 (1 online)')
    ).toBe(true)
    expect(isStandardLogLine('2026-12-19T14:22:08.431Z WARN  [engine] slow step: detail')).toBe(
      true
    )
    expect(isStandardLogLine('2026-12-19T14:22:08.431Z ERROR [web] request failed: boom')).toBe(
      true
    )
    expect(isStandardLogLine('2026-12-19T14:22:08.431Z DEBUG [hub] frame read')).toBe(true)
  })

  it('rejects legacy lines and near-misses', () => {
    expect(isStandardLogLine('[hub] starting up')).toBe(false)
    expect(isStandardLogLine('2026-12-19T14:22:08.431Z INFO paired harnesses')).toBe(false)
    expect(isStandardLogLine('2026-12-19T14:22:08.431Z INFO  hub paired harnesses')).toBe(false)
    expect(isStandardLogLine('plain text')).toBe(false)
  })
})

describe('formatFollowedLogLine', () => {
  it('passes standardized lines through unchanged', () => {
    const line = '2026-12-19T14:22:08.431Z INFO  [hub] paired harnesses: 5 (1 online)'
    expect(formatFollowedLogLine('hub', line)).toBe(line)
  })

  it('prefixes legacy lines with each service name', () => {
    const services: ServiceName[] = ['hub', 'panel', 'engine', 'web', 'lab', 'voice']
    for (const name of services) {
      expect(formatFollowedLogLine(name, 'legacy line')).toBe(`[${name}] legacy line`)
    }
  })
})

describe('followLogs', () => {
  it('shows stored timestamps in the tail without adding a service prefix', async () => {
    const paths = tempPaths()
    const standard = '2026-12-19T14:22:08.431Z INFO  [hub] paired harnesses: 5 (1 online)'
    const legacy = 'old untimestamped line'
    writeFileSync(join(paths.logDir, 'hub.log'), `${standard}\n${legacy}\n`)
    let output = ''
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      return true
    })

    const code = await followLogs({ paths, services: ['hub'], lines: 10, follow: false })

    expect(code).toBe(0)
    expect(output).toBe(`${standard}\n[hub] ${legacy}\n`)
  })

  it('applies the same rule while following, including partial lines and truncation', async () => {
    vi.useFakeTimers()
    const paths = tempPaths()
    const logPath = join(paths.logDir, 'engine.log')
    const first = '2026-12-19T14:22:08.431Z INFO  [engine] started'
    const legacy = 'legacy startup'
    writeFileSync(logPath, `${first}\n${legacy}\n`)
    let output = ''
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      return true
    })

    const pending = followLogs({ paths, services: ['engine'], lines: 10, follow: true })
    expect(output).toBe(`${first}\n[engine] ${legacy}\n`)

    const followed = '2026-12-19T14:22:09.000Z WARN  [engine] slow: detail'
    writeFileSync(logPath, `${first}\n${legacy}\n${followed.slice(0, 20)}`)
    await vi.advanceTimersByTimeAsync(300)
    expect(output).toBe(`${first}\n[engine] ${legacy}\n`)

    writeFileSync(logPath, `${first}\n${legacy}\n${followed}\n`)
    await vi.advanceTimersByTimeAsync(300)
    expect(output).toBe(`${first}\n[engine] ${legacy}\n${followed}\n`)

    const truncated = '2026-12-19T14:23:00.000Z ERROR [engine] restarted'
    writeFileSync(logPath, `${truncated}\n`)
    await vi.advanceTimersByTimeAsync(300)
    expect(output).toBe(`${first}\n[engine] ${legacy}\n${followed}\n${truncated}\n`)

    process.emit('SIGINT', 'SIGINT')
    expect(await pending).toBe(0)
  })
})
