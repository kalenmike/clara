import { describe, expect, it, vi } from 'vitest'
import { HarnessSetup, type HarnessSetupClient } from '../src/index.ts'

type Job = { id: string; state: string; lines: string[]; error?: string }

/** A hub whose adapter comes online once its install job succeeds. */
function fakeHub(jobs: Job[] = [{ id: 'j', state: 'succeeded', lines: [] }]) {
  const hub = { online: [] as string[], dropped: 0, health: {} as Record<string, unknown> }
  const install = {
    harnesses: vi.fn(async () => ({
      harnesses: [
        { kind: 'claude', installed: true, version: '2.1.325' },
        { kind: 'pi', installed: false },
      ],
    })),
    startJob: vi.fn(async (_input: unknown) => ({ id: 'j', state: 'running', lines: [] })),
    job: vi.fn(async () => {
      if (hub.dropped > 0) {
        hub.dropped -= 1
        throw new Error('offline')
      }
      const job = jobs.length > 1 ? jobs.shift()! : jobs[0]!
      if (job.state === 'succeeded') hub.online.push('claude')
      return job
    }),
  }
  const harness = {
    list: vi.fn(async () => hub.online.map((kind) => ({ kind, online: true, ...hub.health }))),
    pairing: {
      create: vi.fn(async (_input: unknown) => ({
        pairing: { id: 'p', code: 'code' },
        registryId: 'official',
      })),
      cancel: vi.fn(async () => ({ ok: true })),
    },
  }
  const client = { install, harness } as unknown as HarnessSetupClient
  const setup = new HarnessSetup({ client: () => client, wait: async () => {} })
  const claude = () => setup.getSnapshot().harnesses.find((item) => item.kind === 'claude')!
  return { hub, install, harness, setup, claude }
}

describe('HarnessSetup', () => {
  it('marks what is installed and links to what is not', async () => {
    const { setup, claude } = fakeHub()
    await setup.detect()
    expect(setup.getSnapshot()).toMatchObject({ loading: false, error: null })
    expect(claude()).toMatchObject({ installed: true, version: '2.1.325', state: 'idle' })
    const pi = setup.getSnapshot().harnesses.find((item) => item.kind === 'pi')
    expect(pi).toMatchObject({ installed: false, installUrl: 'https://pi.dev' })
  })

  it('recognizes a harness that is already connected', async () => {
    const { hub, setup, claude, install } = fakeHub()
    hub.online.push('claude')
    await setup.detect()
    expect(claude().state).toBe('connected')
    await setup.connect('claude')
    expect(install.startJob).not.toHaveBeenCalled()
  })

  it('installs the adapter on the hub machine and waits until it is online', async () => {
    const { setup, claude, install, harness } = fakeHub([
      { id: 'j', state: 'running', lines: ['one'] },
      { id: 'j', state: 'succeeded', lines: ['one', 'two'] },
    ])
    await setup.detect()
    await setup.connect('claude')
    expect(harness.pairing.create).toHaveBeenCalledWith({
      kind: 'claude',
      method: 'local',
      transport: 'local',
    })
    expect(install.startJob).toHaveBeenCalledWith({
      kind: 'claude',
      method: 'local',
      pairingCode: 'code',
      registryId: 'official',
    })
    expect(claude()).toMatchObject({ state: 'connected' })
    expect(claude().log).toBeUndefined()
  })

  it('survives a dropped connection during the install', async () => {
    const { hub, setup, claude } = fakeHub()
    hub.dropped = 2
    await setup.detect()
    await setup.connect('claude')
    expect(claude().state).toBe('connected')
  })

  it('keeps the reason and log of a failed install, then allows another try', async () => {
    const jobs: Job[] = [{ id: 'j', state: 'failed', lines: ['no network'], error: 'Exited 1.' }]
    const { setup, claude, harness } = fakeHub(jobs)
    await setup.detect()
    await setup.connect('claude')
    expect(claude()).toMatchObject({ state: 'failed', error: 'Exited 1.', log: ['no network'] })
    expect(harness.pairing.cancel).toHaveBeenCalledWith({ id: 'p' })

    jobs[0] = { id: 'j', state: 'succeeded', lines: [] }
    await setup.connect('claude')
    expect(claude()).toMatchObject({ state: 'connected', error: undefined })
  })

  it('reports an adapter that installs but never connects', async () => {
    const { setup, claude, harness } = fakeHub()
    harness.list.mockResolvedValue([])
    await setup.detect()
    await setup.connect('claude')
    expect(claude().error).toContain('did not connect')
  })

  it('says what a connected harness still needs, until it is fixed', async () => {
    const { hub, setup, claude } = fakeHub()
    hub.health = { harnessReachable: false, harnessError: 'Claude Code is not signed in.' }
    await setup.detect()
    await setup.connect('claude')
    expect(claude()).toMatchObject({
      state: 'connected',
      notice: 'Claude Code is not signed in.',
    })
    hub.health = { harnessReachable: true }
    await setup.detect()
    expect(claude().notice).toBeUndefined()
  })

  it('treats a hub without detection as finding nothing', async () => {
    const { setup, install } = fakeHub()
    install.harnesses.mockRejectedValueOnce(Object.assign(new Error('no route'), { status: 404 }))
    await setup.detect()
    expect(setup.getSnapshot().error).toBeNull()
    expect(setup.getSnapshot().harnesses.some((item) => item.installed)).toBe(false)
  })
})
