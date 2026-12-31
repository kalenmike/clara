import { describe, expect, it } from 'vitest'
import { commandDisplay, runCaptured, stripAnsi } from '../src/process.mjs'

describe('process helpers', () => {
  it('quotes command display without invoking a shell', () => {
    expect(commandDisplay({ command: 'pnpm', args: ['task', 'release', 'cli patch'] })).toBe(
      "pnpm task release 'cli patch'"
    )
    expect(commandDisplay({ command: null, display: 'Stop the managed process' })).toBe(
      'Stop the managed process'
    )
    expect(stripAnsi('\u001b[31mred\u001b[0m text')).toBe('red text')
  })

  it('captures output and exit codes', async () => {
    const result = await runCaptured({
      command: process.execPath,
      args: ['-e', "console.log('out'); console.error('err'); process.exit(3)"],
    })
    expect(result.ok).toBe(false)
    expect(result.code).toBe(3)
    expect(result.output).toContain('out')
    expect(result.output).toContain('err')
  })

  it('aborts a running command and resolves after it closes', async () => {
    const controller = new AbortController()
    const pending = runCaptured({
      command: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 30000)'],
      signal: controller.signal,
      timeoutMs: 10_000,
    })
    setTimeout(() => controller.abort(), 50)
    const result = await pending
    expect(result.aborted).toBe(true)
    expect(result.ok).toBe(false)
  })

  it('times out a running command', async () => {
    const result = await runCaptured({
      command: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 30000)'],
      timeoutMs: 50,
    })
    expect(result.timedOut).toBe(true)
    expect(result.ok).toBe(false)
  })
})
