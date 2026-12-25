import type { ClaraClient } from '@clara/api-client'

type ClaraSpace = Awaited<ReturnType<ClaraClient['space']['create']>>

export type ProjectSetupSnapshot = {
  busy: boolean
  error: string | null
}

/** The hub calls this needs, from a connected client. */
export type ProjectSetupClient = {
  harness: Pick<ClaraClient['harness'], 'list'>
  space: {
    create: ClaraClient['space']['create']
    device: Pick<ClaraClient['space']['device'], 'add'>
    project: Pick<ClaraClient['space']['project'], 'add'>
  }
}

export type ProjectSetupOptions = {
  /** Read on every call, so a reconnect does not strand a retry. */
  client: () => ProjectSetupClient
  /** What to call the first Space. Defaults to "My space". */
  spaceName?: string
}

export type FirstProject = {
  space: ClaraSpace
  /** The connected harness to start in: one the hub could reach, when any is. */
  harnessID: string | undefined
}

/**
 * Turn one folder into somewhere to work: create the first Space, add the
 * device whose harness is connected, and add the folder as its project.
 */
export class ProjectSetup {
  private readonly options: ProjectSetupOptions
  private readonly listeners = new Set<() => void>()
  private snapshot: ProjectSetupSnapshot = { busy: false, error: null }
  /** Kept after a failure, so a corrected folder does not add a second Space. */
  private spaceID: string | undefined

  constructor(options: ProjectSetupOptions) {
    this.options = options
  }

  getSnapshot = (): ProjectSetupSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Resolves with nothing when it fails; the snapshot holds the reason. */
  create = async (input: { directory: string }): Promise<FirstProject | undefined> => {
    const directory = input.directory.trim()
    if (this.snapshot.busy || !directory) return undefined
    this.update({ busy: true, error: null })
    try {
      const { client, spaceName = 'My space' } = this.options
      const online = (await client().harness.list()).filter((item) => item.online && item.hostID)
      const hostID = online[0]?.hostID
      if (!hostID) throw new Error('Connect a coding agent on this computer first.')

      this.spaceID ??= (await client().space.create({ name: spaceName })).id
      const spaceID = this.spaceID
      await client().space.device.add({ spaceID, hostID })
      const space = await client().space.project.add({ spaceID, hostID, directory })
      const usable = online.find((item) => item.harnessReachable !== false)
      this.update({ busy: false })
      return { space, harnessID: usable?.harnessID }
    } catch (cause) {
      this.update({ busy: false, error: cause instanceof Error ? cause.message : String(cause) })
      return undefined
    }
  }

  private update(patch: Partial<ProjectSetupSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of this.listeners) listener()
  }
}
