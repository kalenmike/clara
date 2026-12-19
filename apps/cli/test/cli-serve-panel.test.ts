import { afterEach, describe, expect, it, vi } from 'vitest'

const servePanel = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('../src/serve/panel.ts', () => ({ servePanel }))

import { runCli } from '../src/cli.ts'

const originalExitCode = process.exitCode

afterEach(() => {
  process.exitCode = originalExitCode
  vi.clearAllMocks()
})

describe('hidden serve dispatch', () => {
  it('wires __serve panel to the panel service entrypoint', async () => {
    await runCli(['__serve', 'panel'])
    expect(servePanel).toHaveBeenCalledTimes(1)
  })
})
