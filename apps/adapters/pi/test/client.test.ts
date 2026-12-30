import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { PiConfig } from '../src/config.ts'
import { PiRpcClient, type PiState } from '../src/pi/client.ts'
import { PiProcessManager, type PiSessionHandle } from '../src/pi/manager.ts'

const fake = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url))

function start(env: NodeJS.ProcessEnv = {}): Promise<PiRpcClient> {
  const cwd = mkdtempSync(join(tmpdir(), 'clara-pi-client-'))
  return PiRpcClient.start({ binary: fake, cwd, env: { ...process.env, ...env }, noSession: true })
}

function running(pid: number | undefined): boolean {
  if (pid === undefined) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('PiRpcClient', () => {
  it('fails the open request and stays usable when Pi crashes', async () => {
    const client = await start({ FAKE_PI_CRASH: '1' })
    await client.request<PiState>({ type: 'get_state' })
    const exits: Array<number | null> = []
    client.onExit((code) => exits.push(code))

    await expect(client.request({ type: 'prompt', message: 'hi' })).rejects.toThrow(
      /Pi exited with code 9: fake crash/
    )
    expect(client.alive).toBe(false)
    // Writes after the exit must be refused, not raised on the dead pipe.
    client.respond({ id: 'ui-1', confirmed: true })
    await expect(client.request({ type: 'get_state' })).rejects.toThrow(/Pi exited with code 9/)
    await client.close()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(exits).toEqual([9])
  })

  it('rejects when the binary is missing', async () => {
    await expect(
      PiRpcClient.start({ binary: '/nonexistent/pi', cwd: tmpdir(), env: process.env })
    ).rejects.toThrow(/ENOENT/)
  })

  it('fails open requests and stops the child on close', async () => {
    const client = await start()
    const pid = client.pid
    const open = client.request({ type: 'unanswered' }, 60_000)
    const closed = client.close()
    await expect(open).rejects.toThrow('The Pi process is closing')
    await closed
    expect(running(pid)).toBe(false)
  })
})

describe('PiProcessManager', () => {
  it('stops a child that was still starting when the adapter shut down', async () => {
    const root = mkdtempSync(join(tmpdir(), 'clara-pi-manager-'))
    const config: PiConfig = { piPath: fake, agentDir: root, sessionDir: root }
    const manager = new PiProcessManager({
      config,
      binary: fake,
      onEvent: () => {},
      onUiRequest: () => {},
      onExit: () => {},
    })
    const opening = manager.open({
      sessionID: 'starting',
      path: join(root, 'starting.jsonl'),
      cwd: root,
      existing: false,
    })
    await manager.close()
    const handle: PiSessionHandle = await opening
    expect(handle.client.alive).toBe(false)
    expect(running(handle.client.pid)).toBe(false)
  })
})
