import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearDeadEnginePid } from '../src/service/engine-pid.ts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-engine-pid-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' })
  const pid = child.pid
  if (pid === undefined) throw new Error('child has no pid')
  return new Promise((resolve, reject) => {
    child.once('exit', () => resolve(pid))
    child.once('error', reject)
  })
}

describe('clearDeadEnginePid', () => {
  it('removes a pid file for a process that is gone', async () => {
    const file = join(dir, 'engine.pid')
    writeFileSync(file, `${await deadPid()}\n`)

    clearDeadEnginePid(dir)

    expect(existsSync(file)).toBe(false)
  })

  it('keeps a pid file that names a live process', () => {
    const file = join(dir, 'engine.pid')
    writeFileSync(file, `${process.pid}\n`)

    clearDeadEnginePid(dir)

    expect(existsSync(file)).toBe(true)
  })

  it('removes the legacy pid file', async () => {
    const file = join(dir, 'orchestrator.pid')
    writeFileSync(file, `${await deadPid()}\n`)

    clearDeadEnginePid(dir)

    expect(existsSync(file)).toBe(false)
  })
})
