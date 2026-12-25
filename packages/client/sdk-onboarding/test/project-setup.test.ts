import { describe, expect, it, vi } from 'vitest'
import { ProjectSetup, type ProjectSetupClient } from '../src/index.ts'

function fakeHub() {
  const harnesses = [
    { harnessID: 'old', hostID: 'away', online: false },
    { harnessID: 'claude', hostID: 'pc', online: true, harnessReachable: false },
    { harnessID: 'opencode', hostID: 'pc', online: true, harnessReachable: true },
  ]
  const create = vi.fn(async (_input: unknown) => ({ id: 's1' }))
  const addDevice = vi.fn(async (_input: unknown) => ({ id: 's1' }))
  const addProject = vi.fn(async (_input: unknown) => ({ id: 's1', projects: [{ id: 'p1' }] }))
  const client = {
    harness: { list: async () => harnesses },
    space: { create, device: { add: addDevice }, project: { add: addProject } },
  } as unknown as ProjectSetupClient
  return {
    harnesses,
    create,
    addDevice,
    addProject,
    setup: new ProjectSetup({ client: () => client }),
  }
}

describe('ProjectSetup', () => {
  it('creates a Space with this device and the folder', async () => {
    const { setup, create, addDevice, addProject } = fakeHub()
    const result = await setup.create({ directory: ' /work/app ' })
    expect(create).toHaveBeenCalledWith({ name: 'My space' })
    expect(addDevice).toHaveBeenCalledWith({ spaceID: 's1', hostID: 'pc' })
    expect(addProject).toHaveBeenCalledWith({
      spaceID: 's1',
      hostID: 'pc',
      directory: '/work/app',
    })
    // Claude Code is connected but signed out, so work starts in OpenCode.
    expect(result).toMatchObject({ space: { id: 's1' }, harnessID: 'opencode' })
    expect(setup.getSnapshot()).toEqual({ busy: false, error: null })
  })

  it('reuses the Space when a wrong folder is corrected', async () => {
    const { setup, create, addProject } = fakeHub()
    addProject.mockRejectedValueOnce(new Error('No such folder'))
    expect(await setup.create({ directory: '/typo' })).toBeUndefined()
    expect(setup.getSnapshot().error).toBe('No such folder')
    expect(await setup.create({ directory: '/work' })).toBeDefined()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('names no harness when none can work yet', async () => {
    const { setup, harnesses } = fakeHub()
    harnesses.pop()
    expect((await setup.create({ directory: '/work' }))?.harnessID).toBeUndefined()
  })

  it('needs a connected harness before it creates anything', async () => {
    const { setup, harnesses, create } = fakeHub()
    harnesses.splice(1)
    await setup.create({ directory: '/work' })
    expect(setup.getSnapshot().error).toContain('Connect a coding agent')
    expect(create).not.toHaveBeenCalled()
  })
})
