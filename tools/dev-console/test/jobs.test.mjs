import { describe, expect, it } from 'vitest'
import { JobRunner, JobRunnerError } from '../src/jobs.mjs'
import { waitFor } from './helpers.mjs'

function nodeSpec(script) {
  return { command: process.execPath, args: ['-e', script] }
}

function makeRunner(options = {}) {
  return new JobRunner({ root: process.cwd(), killGraceMs: 300, ...options })
}

async function settled(runner, id) {
  return waitFor(() => {
    const job = runner.get(id)
    return job && job.status !== 'running' ? job : null
  })
}

describe('JobRunner', () => {
  it('streams combined output and records a successful exit', async () => {
    const updates = []
    const runner = makeRunner({ onChange: (job) => updates.push(job) })
    const started = runner.start(nodeSpec("console.log('hello'); console.error('warning')"), {
      actionID: 'test',
      label: 'Test job',
      cancellable: true,
    })
    const job = await settled(runner, started.id)
    expect(job.status).toBe('succeeded')
    expect(job.exitCode).toBe(0)
    expect(job.output).toContain('hello')
    expect(job.output).toContain('warning')
    expect(updates.length).toBeGreaterThan(1)
    expect(runner.active).toBeNull()
    expect(runner.recent()[0].id).toBe(job.id)
  })

  it('allows only one changing job at a time', async () => {
    const runner = makeRunner()
    const first = runner.start(nodeSpec('setTimeout(() => {}, 30000)'), {
      actionID: 'first',
      label: 'First',
      cancellable: true,
    })
    expect(() =>
      runner.start(nodeSpec('process.exit(0)'), { actionID: 'second', label: 'Second' })
    ).toThrow(JobRunnerError)
    expect(runner.hasActive()).toBe(true)
    runner.cancel(first.id)
    expect((await settled(runner, first.id)).status).toBe('cancelled')
  })

  it('refuses cancellation for actions that opt out', async () => {
    const runner = makeRunner()
    const created = runner.start(nodeSpec('setTimeout(() => {}, 30000)'), {
      actionID: 'release',
      label: 'Release',
      cancellable: false,
    })
    expect(() => runner.cancel(created.id)).toThrow(/cannot be cancelled/)
    await runner.shutdown()
    await settled(runner, created.id)
  })

  it('bounds output while marking truncation', async () => {
    const runner = makeRunner({ maxOutputBytes: 50 })
    const started = runner.start(nodeSpec("process.stdout.write('x'.repeat(200))"), {
      actionID: 'noisy',
      label: 'Noisy',
      cancellable: true,
    })
    const job = await settled(runner, started.id)
    expect(job.status).toBe('succeeded')
    expect(job.output.startsWith('[earlier output truncated]\n')).toBe(true)
    expect(job.output.length).toBeLessThan(90)
  })

  it('reports spawn failures as a failed job or start error', async () => {
    const runner = makeRunner({
      spawnImpl: () => {
        throw new Error('no such executable')
      },
    })
    expect(() =>
      runner.start(nodeSpec(''), { actionID: 'missing', label: 'Missing', cancellable: true })
    ).toThrow(/Could not start/)
  })
})
