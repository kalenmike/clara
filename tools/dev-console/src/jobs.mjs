// Runs one changing finite action at a time, streams bounded output, and owns
// cancellation of the action's whole process group.

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cleanEnv, commandDisplay, executableFor, killProcessTree, stripAnsi } from './process.mjs'

const MAX_RECENT_JOBS = 25
const DEFAULT_OUTPUT_LIMIT = 256 * 1024

export class JobRunnerError extends Error {
  constructor(message, code = 'job_error') {
    super(message)
    this.name = 'JobRunnerError'
    this.code = code
  }
}

function appendOutput(job, chunk, limit) {
  if (!chunk) return
  if (chunk.length >= limit) {
    job.output = chunk.slice(-limit)
    job.truncated = true
    return
  }
  const combined = job.output + chunk
  if (combined.length <= limit) {
    job.output = combined
    return
  }
  job.output = combined.slice(-limit)
  job.truncated = true
}

export class JobRunner {
  constructor({
    root,
    onChange = () => {},
    spawnImpl = spawn,
    env = process.env,
    platform = process.platform,
    now = Date.now,
    createID = randomUUID,
    maxOutputBytes = DEFAULT_OUTPUT_LIMIT,
    killGraceMs = 5_000,
  }) {
    this.root = root
    this.onChange = onChange
    this.spawnImpl = spawnImpl
    this.env = env
    this.platform = platform
    this.now = now
    this.createID = createID
    this.maxOutputBytes = maxOutputBytes
    this.killGraceMs = killGraceMs
    this.entries = new Map()
    this.order = []
    this.activeID = null
  }

  get active() {
    return this.activeID ? this.publicJob(this.entries.get(this.activeID), true) : null
  }

  hasActive() {
    return this.activeID !== null
  }

  start(spec, { actionID, label, effect = 'local', cancellable = false }) {
    if (this.activeID) {
      const active = this.entries.get(this.activeID)
      throw new JobRunnerError(`"${active.job.label}" is still running.`, 'busy')
    }
    if (!spec?.command) throw new JobRunnerError('This action has no executable command.')

    const startedAtMs = this.now()
    const job = {
      id: this.createID(),
      actionID,
      label,
      status: 'running',
      startedAt: new Date(startedAtMs).toISOString(),
      startedAtMs,
      endedAt: null,
      durationMs: 0,
      exitCode: null,
      signal: null,
      cancellable,
      cancelling: false,
      effect,
      command: commandDisplay(spec),
      output: '',
      truncated: false,
    }

    let child
    try {
      child = this.spawnImpl(executableFor(spec.command, this.platform), spec.args ?? [], {
        cwd: this.root,
        env: cleanEnv(this.env),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: this.platform !== 'win32',
        windowsHide: true,
      })
    } catch (error) {
      throw new JobRunnerError(
        `Could not start ${spec.command}: ${error instanceof Error ? error.message : String(error)}`,
        'spawn_failed'
      )
    }

    let resolveDone
    const done = new Promise((resolve) => {
      resolveDone = resolve
    })
    const entry = { job, child, done, finished: false, resolveDone, killTimer: undefined }
    this.entries.set(job.id, entry)
    this.order.unshift(job.id)
    this.activeID = job.id

    const finish = (code, signal, failure) => {
      if (entry.finished) return
      entry.finished = true
      clearTimeout(entry.killTimer)
      const endedAtMs = this.now()
      if (failure) appendOutput(job, `\n${failure}\n`, this.maxOutputBytes)
      job.endedAt = new Date(endedAtMs).toISOString()
      job.durationMs = Math.max(0, endedAtMs - startedAtMs)
      job.exitCode = typeof code === 'number' ? code : null
      job.signal = signal ?? null
      job.status = job.cancelling ? 'cancelled' : code === 0 && !failure ? 'succeeded' : 'failed'
      if (this.activeID === job.id) this.activeID = null
      this.trimHistory()
      this.onChange(this.publicJob(entry))
      entry.resolveDone(this.publicJob(entry))
    }

    const collect = (data) => {
      if (entry.finished) return
      appendOutput(job, stripAnsi(data.toString()), this.maxOutputBytes)
      this.onChange(this.publicJob(entry))
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('error', (error) => {
      finish(null, null, `[process error] ${error.message}`)
    })
    child.on('close', (code, signal) => {
      finish(code, signal)
    })

    this.onChange(this.publicJob(entry))
    return this.publicJob(entry)
  }

  get(id) {
    const entry = this.entries.get(id)
    return entry ? this.publicJob(entry) : null
  }

  list() {
    return this.order.map((id) => this.summary(this.entries.get(id).job))
  }

  recent() {
    return this.list().slice(0, 12)
  }

  cancel(id) {
    const entry = this.entries.get(id)
    if (!entry) throw new JobRunnerError('That job no longer exists.', 'not_found')
    if (entry.finished) throw new JobRunnerError('That job already finished.', 'not_running')
    if (!entry.job.cancellable) {
      throw new JobRunnerError('This action cannot be cancelled safely.', 'not_cancellable')
    }
    this.requestCancel(entry)
    return this.publicJob(entry)
  }

  requestCancel(entry) {
    if (entry.finished || entry.job.cancelling) return
    entry.job.cancelling = true
    killProcessTree(entry.child, 'SIGTERM', { platform: this.platform })
    entry.killTimer = setTimeout(() => {
      if (!entry.finished) killProcessTree(entry.child, 'SIGKILL', { platform: this.platform })
    }, this.killGraceMs)
    entry.killTimer.unref?.()
    this.onChange(this.publicJob(entry))
  }

  trimHistory() {
    while (this.order.length > MAX_RECENT_JOBS) {
      const id = this.order[this.order.length - 1]
      const entry = this.entries.get(id)
      if (!entry || !entry.finished) break
      this.entries.delete(id)
      this.order.pop()
    }
  }

  async shutdown() {
    const running = [...this.entries.values()].filter((entry) => !entry.finished)
    for (const entry of running) this.requestCancel(entry)
    if (running.length === 0) return
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, this.killGraceMs + 1_000)
      timer.unref?.()
    })
    await Promise.race([Promise.all(running.map((entry) => entry.done)), timeout])
    clearTimeout(timer)
    for (const entry of running) {
      if (!entry.finished) killProcessTree(entry.child, 'SIGKILL', { platform: this.platform })
    }
  }

  publicJob(entry, summary = false) {
    const job = entry.job
    const output =
      job.truncated && job.output ? `[earlier output truncated]\n${job.output}` : job.output
    const result = {
      id: job.id,
      actionID: job.actionID,
      label: job.label,
      status: job.status,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      durationMs: job.durationMs,
      exitCode: job.exitCode,
      signal: job.signal,
      cancellable: job.cancellable,
      effect: job.effect,
      command: job.command,
    }
    if (!summary) {
      result.cancelling = job.cancelling
      result.output = output
    }
    return result
  }

  summary(job) {
    return {
      id: job.id,
      actionID: job.actionID,
      label: job.label,
      status: job.status,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      durationMs: job.durationMs,
      exitCode: job.exitCode,
      cancellable: job.cancellable,
      effect: job.effect,
    }
  }
}
