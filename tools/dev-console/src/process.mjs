// Child-process helpers shared by finite actions and the managed dev registry.

import { spawn } from 'node:child_process'

const ANSI_PATTERN = /\u001b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g
const SAFE_ARGUMENT = /^[A-Za-z0-9_./:=@+-]+$/

export function cleanEnv(env = process.env) {
  return { ...env, NO_COLOR: '1', FORCE_COLOR: '0' }
}

export function executableFor(name, platform = process.platform) {
  if (platform === 'win32' && (name === 'pnpm' || name === 'clara')) return `${name}.cmd`
  return name
}

function quoteArgument(argument) {
  const text = String(argument)
  if (text !== '' && SAFE_ARGUMENT.test(text)) return text
  return `'${text.replaceAll("'", "'\\''")}'`
}

export function commandDisplay(spec) {
  if (!spec.command) return spec.display ?? ''
  return [spec.command, ...(spec.args ?? [])].map(quoteArgument).join(' ')
}

export function stripAnsi(text) {
  return String(text).replace(ANSI_PATTERN, '')
}

export function killProcessTree(child, signal = 'SIGTERM', { platform = process.platform } = {}) {
  if (!child?.pid) return
  if (platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    }).unref()
    return
  }
  try {
    process.kill(-child.pid, signal)
  } catch {
    try {
      child.kill(signal)
    } catch {
      // The process already exited.
    }
  }
}

function appendBounded(current, chunk, maxBytes) {
  if (chunk.length >= maxBytes) return { text: chunk.slice(-maxBytes), truncated: true }
  const combined = current + chunk
  if (combined.length <= maxBytes) return { text: combined, truncated: false }
  return { text: combined.slice(-maxBytes), truncated: true }
}

/**
 * Run a finite command and collect its output. Used for state probes and
 * dry-run previews; long-running actions use JobRunner instead.
 */
export function runCaptured({
  command,
  args = [],
  cwd,
  env = process.env,
  timeoutMs = 45_000,
  maxBytes = 512 * 1024,
  spawnImpl = spawn,
  platform = process.platform,
  signal,
}) {
  if (signal?.aborted) {
    return Promise.resolve({
      output: '',
      truncated: false,
      timedOut: false,
      aborted: true,
      ok: false,
      code: null,
      signal: null,
      error: 'aborted',
    })
  }
  return new Promise((resolve) => {
    let settled = false
    let output = ''
    let truncated = false
    let timedOut = false
    let aborted = false
    let forceTimer

    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(forceTimer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ output, truncated, timedOut, aborted, ...result })
    }

    let child
    try {
      child = spawnImpl(executableFor(command, platform), args, {
        cwd,
        env: cleanEnv(env),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: platform !== 'win32',
        windowsHide: true,
      })
    } catch (error) {
      resolve({
        output: '',
        truncated: false,
        timedOut: false,
        aborted: false,
        ok: false,
        code: null,
        signal: null,
        error: error instanceof Error ? error.message : String(error),
      })
      return
    }

    const collect = (data) => {
      const next = appendBounded(output, stripAnsi(data.toString()), maxBytes)
      output = next.text
      truncated = truncated || next.truncated
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)

    const onAbort = () => {
      aborted = true
      killProcessTree(child, 'SIGTERM', { platform })
      forceTimer = setTimeout(() => killProcessTree(child, 'SIGKILL', { platform }), 2_000)
      forceTimer.unref?.()
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child, 'SIGTERM', { platform })
      forceTimer = setTimeout(() => killProcessTree(child, 'SIGKILL', { platform }), 2_000)
      forceTimer.unref?.()
    }, timeoutMs)
    timer.unref?.()

    child.on('error', (error) => {
      finish({ ok: false, code: null, signal: null, error: error.message })
    })
    child.on('close', (code, signal) => {
      finish({ ok: !aborted && !timedOut && code === 0, code, signal, error: null })
    })
  })
}
