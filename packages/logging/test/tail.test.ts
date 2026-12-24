import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readLogTail } from '../src/tail.ts'

const roots: string[] = []

function logFile(content: string): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-tail-'))
  roots.push(root)
  const path = join(root, 'runner.log')
  writeFileSync(path, content)
  return path
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('readLogTail', () => {
  it('returns the last lines and marks a shortened log', () => {
    const path = logFile('one\ntwo\nthree\n')
    expect(readLogTail(path, 2)).toEqual({ exists: true, lines: ['two', 'three'], truncated: true })
    expect(readLogTail(path, 5)).toMatchObject({ lines: ['one', 'two', 'three'], truncated: false })
  })

  it('reads a missing log as empty', () => {
    expect(readLogTail('/nonexistent/runner.log', 5)).toEqual({
      exists: false,
      lines: [],
      truncated: false,
    })
  })

  it('drops the partial first line of a log beyond the read window', () => {
    const path = logFile(`${'x'.repeat(300 * 1024)}\nlast\n`)
    expect(readLogTail(path, 5)).toEqual({ exists: true, lines: ['last'], truncated: true })
  })
})
