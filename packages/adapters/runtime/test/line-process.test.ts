import { describe, expect, it } from 'vitest'
import { LineProcess, type LineProcessOptions } from '../src/line-process.ts'
import { PendingRequests } from '../src/pending-requests.ts'

type Exit = { code: number | null; signal: NodeJS.Signals | null }

/** Run a Node one-liner as the child and collect what it reports. */
function run(script: string, extra: Partial<LineProcessOptions> = {}) {
  const lines: string[] = []
  const errors: Error[] = []
  let settle: (exit: Exit) => void = () => {}
  const exited = new Promise<Exit>((resolve) => {
    settle = resolve
  })
  const child = new LineProcess({
    binary: process.execPath,
    args: ['-e', script],
    onLine: (line) => lines.push(line),
    onExit: (code, signal) => settle({ code, signal }),
    onError: (cause) => errors.push(cause),
    ...extra,
  })
  return { child, lines, errors, exited }
}

const ECHO = `
  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    for (let at; (at = buffer.indexOf('\\n')) >= 0; buffer = buffer.slice(at + 1)) {
      process.stdout.write(buffer.slice(0, at + 1))
    }
  })
`

async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(check()).toBe(true)
}

describe('LineProcess', () => {
  it('splits stdout on newlines only and skips blank lines', async () => {
    const { child, lines } = run(ECHO)
    await child.ready()
    expect(child.write({ text: 'a\u2028b\u2029c' })).toBe(true)
    expect(child.write({ text: 'second' })).toBe(true)
    await until(() => lines.length === 2)
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { text: 'a\u2028b\u2029c' },
      { text: 'second' },
    ])
    await child.close()
  })

  it('joins a line that arrives in pieces and drops a carriage return', async () => {
    const { lines, exited } = run(`
      process.stdout.write('{"a":')
      setTimeout(() => process.stdout.write('1}\\r\\n\\n{"b":2}\\n'), 20)
    `)
    await exited
    await until(() => lines.length === 2)
    expect(lines).toEqual(['{"a":1}', '{"b":2}'])
  })

  it('rejects ready and reports no exit when the binary is missing', async () => {
    let exits = 0
    const child = new LineProcess({
      binary: '/nonexistent/clara-harness',
      args: [],
      onLine: () => {},
      onExit: () => exits++,
    })
    await expect(child.ready()).rejects.toThrow(/ENOENT/)
    expect(child.alive).toBe(false)
    expect(child.write({})).toBe(false)
    await child.close()
    expect(exits).toBe(0)
  })

  it('reports a crash once, with the stderr tail', async () => {
    const { child, exited } = run(`console.error('boom'); process.exit(3)`)
    expect(await exited).toEqual({ code: 3, signal: null })
    await until(() => child.stderrTail === 'boom')
    expect(child.alive).toBe(false)
    expect(child.describe('Pi')).toBe('Pi exited with code 3: boom')
  })

  it('survives writes to a child that has exited', async () => {
    const { child, exited, errors } = run(`process.exit(0)`)
    await child.ready()
    // Before the exit is seen, these land on a closing pipe and raise EPIPE.
    for (let index = 0; index < 50; index++) child.write({ index, pad: 'x'.repeat(4096) })
    await exited
    expect(child.write({ after: true })).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(errors).toEqual([])
  })

  it('stops a child that closed its stdin', async () => {
    const { child, exited } = run(`require('node:fs').closeSync(0); setInterval(() => {}, 1000)`)
    await child.ready()
    await new Promise((resolve) => setTimeout(resolve, 100))
    const pad = 'x'.repeat(64 * 1024)
    for (let index = 0; index < 20 && child.alive; index++) {
      child.write({ pad })
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect((await exited).signal).toBe('SIGTERM')
  })

  it('lets the child finish when stdin closes', async () => {
    const { child, exited } = run(`
      process.stdin.resume()
      process.stdin.on('end', () => process.exit(7))
    `)
    await child.ready()
    await child.close(2_000)
    expect(await exited).toEqual({ code: 7, signal: null })
  })

  it('escalates to SIGKILL when the child ignores SIGTERM', async () => {
    const { child, exited, lines } = run(`
      process.on('SIGTERM', () => {})
      process.stdin.resume()
      setInterval(() => {}, 1000)
      console.log('ready')
    `)
    await child.ready()
    await until(() => lines.length === 1)
    const first = child.close(0)
    expect(child.close()).toBe(first)
    expect(child.alive).toBe(false)
    await first
    expect(await exited).toEqual({ code: null, signal: 'SIGKILL' })
    expect(child.describe('Codex')).toBe('Codex exited on SIGKILL')
  }, 10_000)

  it('keeps reading after a line handler throws', async () => {
    const seen: string[] = []
    const { exited } = run(`console.log('one'); console.log('two')`, {
      onLine: (line) => {
        seen.push(line)
        throw new Error('handler failed')
      },
    })
    await exited
    await until(() => seen.length === 2)
    expect(seen).toEqual(['one', 'two'])
  })
})

describe('PendingRequests', () => {
  it('settles a taken request and forgets it', async () => {
    const pending = new PendingRequests<number>()
    const answer = pending.add<string>(1)
    pending.take(1)?.resolve('done')
    await expect(answer).resolves.toBe('done')
    expect(pending.take(1)).toBeUndefined()
  })

  it('rejects with the timeout error and drops the request', async () => {
    const pending = new PendingRequests<string>()
    const answer = pending.add('a', { timeoutMs: 10, timeout: () => new Error('too slow') })
    await expect(answer).rejects.toThrow('too slow')
    expect(pending.take('a')).toBeUndefined()
  })

  it('waits without a limit when the timeout is 0', async () => {
    const pending = new PendingRequests<number>()
    const answer = pending.add<number>(1, { timeoutMs: 0 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    pending.take(1)?.resolve(42)
    await expect(answer).resolves.toBe(42)
  })

  it('finds the oldest request by label', () => {
    const pending = new PendingRequests<string>()
    void pending.add('a', { label: 'get_state' })
    void pending.add('b', { label: 'prompt' })
    void pending.add('c', { label: 'get_state' })
    expect(pending.findByLabel('get_state')).toBe('a')
    expect(pending.findByLabel('missing')).toBeUndefined()
  })

  it('fails every pending request', async () => {
    const pending = new PendingRequests<number>()
    const answers = [pending.add(1), pending.add(2, { timeoutMs: 60_000 })]
    pending.failAll(new Error('gone'))
    for (const answer of answers) await expect(answer).rejects.toThrow('gone')
  })
})
