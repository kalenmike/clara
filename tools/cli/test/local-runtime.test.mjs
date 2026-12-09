import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  pidPath,
  processAlive,
  readPid,
  recordPid,
  stateDir,
  stopDetached,
} from '../src/lib/local-runtime.mjs'

function spawnFixture(args = []) {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', ...args], {
    stdio: 'ignore',
  })
}

it('uses CLARA_DATA_DIR for local pid and log paths', () => {
  const previous = process.env.CLARA_DATA_DIR
  process.env.CLARA_DATA_DIR = '/tmp/clara-local-test'
  try {
    expect(stateDir()).toBe('/tmp/clara-local-test')
    expect(pidPath('server')).toBe('/tmp/clara-local-test/server.pid')
  } finally {
    if (previous === undefined) delete process.env.CLARA_DATA_DIR
    else process.env.CLARA_DATA_DIR = previous
  }
})

it('reports a stale pid file without treating it as running', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-local-'))
  const previous = process.env.CLARA_DATA_DIR
  process.env.CLARA_DATA_DIR = dir
  t.onTestFinished(() => {
    if (previous === undefined) delete process.env.CLARA_DATA_DIR
    else process.env.CLARA_DATA_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(pidPath('server'), '999999\n')
  expect(readPid('server')).toEqual({ present: true, pid: 999999, alive: false })
})

it('stops a discovered process when the pid file is stale', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-local-'))
  const previous = process.env.CLARA_DATA_DIR
  process.env.CLARA_DATA_DIR = dir
  writeFileSync(pidPath('web'), '999999\n')
  const child = spawnFixture(['local-web.mjs'])
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill('SIGKILL')
    if (previous === undefined) delete process.env.CLARA_DATA_DIR
    else process.env.CLARA_DATA_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  })
  const exited = once(child, 'exit')

  const result = await stopDetached({
    name: 'web',
    patterns: ['local-web.mjs'],
    discover: async () => child.pid,
    timeoutMs: 3_000,
    killTimeoutMs: 3_000,
  })

  expect({ status: result.status, pid: result.pid }).toEqual({ status: 'stopped', pid: child.pid })
  await exited
  expect(existsSync(pidPath('web'))).toBe(false)
})

it('escalates to SIGKILL when the process ignores SIGTERM', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-local-'))
  const previous = process.env.CLARA_DATA_DIR
  process.env.CLARA_DATA_DIR = dir
  const child = spawn(
    process.execPath,
    [
      '-e',
      "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)",
      'local-web.mjs',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  )
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill('SIGKILL')
    if (previous === undefined) delete process.env.CLARA_DATA_DIR
    else process.env.CLARA_DATA_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  })
  if (!child.stdout) throw new Error('child did not expose stdout')
  await once(child.stdout, 'data')
  recordPid('web', child.pid)
  const exited = once(child, 'exit')

  const result = await stopDetached({
    name: 'web',
    patterns: ['local-web.mjs'],
    timeoutMs: 200,
    killTimeoutMs: 3_000,
  })

  expect(result.status).toBe('stopped')
  expect(result.escalated).toBeTruthy()
  await exited
})

it('leaves a live pid alone when its command is another service', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'clara-local-'))
  const previous = process.env.CLARA_DATA_DIR
  process.env.CLARA_DATA_DIR = dir
  const child = spawnFixture(['another-service.mjs'])
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill('SIGKILL')
    if (previous === undefined) delete process.env.CLARA_DATA_DIR
    else process.env.CLARA_DATA_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  })
  recordPid('web', child.pid)

  const result = await stopDetached({
    name: 'web',
    patterns: ['local-web.mjs'],
    timeoutMs: 200,
  })

  expect(result.status).toBe('foreign')
  expect(result.pid).toBe(child.pid)
  expect(processAlive(child.pid)).toBe(true)
  expect(existsSync(pidPath('web'))).toBe(false)
})
