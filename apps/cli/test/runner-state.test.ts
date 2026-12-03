import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { followRunnerLog } from '../src/state/runner.ts'

const roots: string[] = []

function tempLogPath(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-runner-log-'))
  roots.push(root)
  return join(root, 'runner.log')
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('runner logs', () => {
  it('prints the requested tail without following', async () => {
    const path = tempLogPath()
    writeFileSync(path, 'one\ntwo\nthree\n')
    const lines: string[] = []
    const original = console.log
    console.log = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
    try {
      const code = await followRunnerLog({ path, lines: 2, follow: false })
      expect(code).toBe(0)
    } finally {
      console.log = original
    }
    expect(lines).toEqual(['two', 'three'])
  })

  it('reports a missing log', async () => {
    const path = tempLogPath()
    const errors: string[] = []
    const original = console.error
    console.error = (...parts: unknown[]) => errors.push(parts.map(String).join(' '))
    try {
      const code = await followRunnerLog({ path, lines: 10, follow: false })
      expect(code).toBe(1)
    } finally {
      console.error = original
    }
    expect(errors.join('\n')).toContain('No runner log yet')
  })
})
