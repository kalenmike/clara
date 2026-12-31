import { EventEmitter } from 'node:events'

/** A deterministic child_process.spawn stand-in for state and preview tests. */
export function fakeSpawn(handler) {
  const calls = []
  const spawnImpl = (command, args, options) => {
    const call = { command, args: [...args], options }
    calls.push(call)
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.pid = 4242 + calls.length
    Promise.resolve()
      .then(() => handler(call))
      .then((result) => {
        if (!result) return
        if (result.error) {
          child.emit('error', new Error(result.error))
          return
        }
        if (result.stdout) child.stdout.emit('data', Buffer.from(result.stdout))
        if (result.stderr) child.stderr.emit('data', Buffer.from(result.stderr))
        child.emit('close', result.code ?? 0, result.signal ?? null)
      })
      .catch((error) => child.emit('error', error))
    return child
  }
  spawnImpl.calls = calls
  return spawnImpl
}

export async function waitFor(predicate, { timeout = 5_000, interval = 20 } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await predicate()
    if (value) return value
    if (Date.now() >= deadline) throw new Error('Timed out waiting for condition.')
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
}
