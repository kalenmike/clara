import { describe, expect, it } from 'vitest'
import type { ClaraProjectLocation, ClaraSpace, ClaraThread } from '@clara/api-contract'
import { describeStartFallback, resolveNewThreadTarget } from './new-thread-target'
import {
  draftFolderLocations,
  folderLocation,
  projectFolders,
  spaceDeviceProjects,
} from './project-devices'

function location(
  id: string,
  hostID: string,
  overrides: Partial<ClaraProjectLocation> = {}
): ClaraProjectLocation {
  return {
    id,
    projectID: 'p',
    harnessID: `claude-${hostID}`,
    harnessKind: 'claude',
    harnessLabel: 'Claude',
    hostID,
    online: true,
    directory: '/repo',
    harnessProjectIDs: ['x'],
    linked: true,
    ...overrides,
  }
}

function space(
  projects: Record<string, ClaraProjectLocation[]>,
  defaultProjectID?: string
): ClaraSpace {
  return {
    id: 's',
    time: { created: 0, updated: 0, active: 0 },
    ...(defaultProjectID ? { defaultProjectID } : {}),
    devices: ['desktop', 'laptop'].map((hostID) => ({
      hostID,
      name: hostID,
      type: 'local' as const,
      online: true,
      harnesses: [],
    })),
    projects: Object.entries(projects).map(([id, locations]) => ({
      id,
      spaceID: 's',
      name: id,
      canonical: '/repo',
      time: { created: 0, updated: 0 },
      locations: locations.map((item) => ({ ...item, projectID: id })),
    })),
  }
}

const history = (lastProjectID: string | null, lastLocation: string | null = null) => ({
  lastProjectID,
  lastLocationID: () => lastLocation,
})

describe('resolveNewThreadTarget', () => {
  it('opens the project last used, then the default, without a notice', () => {
    const both = space({ a: [location('a1', 'desktop')], b: [location('b1', 'desktop')] }, 'b')
    expect(resolveNewThreadTarget(both, history('a'))).toMatchObject({ project: { id: 'a' } })
    const first = resolveNewThreadTarget(both, history(null))
    expect(first?.project.id).toBe('b')
    expect(first?.fallback).toBeUndefined()
  })

  it('falls back to the default and says so when the last project is offline', () => {
    const target = resolveNewThreadTarget(
      space(
        { a: [location('a1', 'laptop', { online: false })], b: [location('b1', 'desktop')] },
        'b'
      ),
      history('a')
    )
    expect(target?.project.id).toBe('b')
    expect(describeStartFallback(target!.fallback!)).toBe(
      'a is offline. Using b, this Space’s default.'
    )
  })

  it('uses the first online project when the default is offline too', () => {
    const offline = { online: false }
    const target = resolveNewThreadTarget(
      space(
        {
          a: [location('a1', 'laptop', offline)],
          b: [location('b1', 'laptop', offline)],
          c: [location('c1', 'desktop')],
        },
        'b'
      ),
      history('a')
    )
    expect(target?.project.id).toBe('c')
    expect(target?.fallback).toMatchObject({ wanted: 'a', using: 'c', isDefault: false })
  })

  it('stays in the project on another device before changing project', () => {
    const target = resolveNewThreadTarget(
      space(
        {
          a: [location('a1', 'laptop', { online: false }), location('a2', 'desktop')],
          b: [location('b1', 'desktop')],
        },
        'b'
      ),
      history('a', 'a1')
    )
    expect(target?.location.id).toBe('a2')
    expect(target?.fallback).toMatchObject({ kind: 'device', wanted: 'laptop', using: 'desktop' })
  })

  it('changes harness on the same device without a notice', () => {
    const target = resolveNewThreadTarget(
      space({
        a: [
          location('a1', 'desktop', { harnessID: 'pi', online: false }),
          location('a2', 'laptop'),
          location('a3', 'desktop'),
        ],
      }),
      history('a', 'a1')
    )
    expect(target?.location.id).toBe('a3')
    expect(target?.fallback).toBeUndefined()
  })

  it('keeps the harness of the newest thread and skips missing folders', () => {
    const thread = (harnessID: string, updated: number) =>
      ({ projectID: 'a', harnessID, time: { created: 0, updated } }) as ClaraThread
    const target = resolveNewThreadTarget(
      space({
        a: [
          location('a0', 'desktop', { missing: true }),
          location('a1', 'desktop', { harnessID: 'pi' }),
          location('a2', 'desktop', { harnessID: 'open' }),
        ],
      }),
      { ...history('a'), threads: [thread('pi', 1), thread('open', 2)] }
    )
    expect(target?.location.id).toBe('a2')
  })

  it('has no target when nothing is online', () => {
    expect(
      resolveNewThreadTarget(
        space({ a: [location('a1', 'desktop', { online: false })] }),
        history('a')
      )
    ).toBeUndefined()
  })
})

describe('project devices', () => {
  const shared = space({
    a: [
      location('a1', 'desktop'),
      location('a2', 'desktop', { harnessID: 'pi' }),
      location('a3', 'laptop', { directory: '/src/repo' }),
    ],
  })

  it('lists one folder per device and groups them for the Space page', () => {
    const folders = projectFolders(shared, shared.projects[0]!)
    expect(folders.map((item) => [item.deviceName, item.directory, item.locations.length])).toEqual(
      [
        ['desktop', '/repo', 2],
        ['laptop', '/src/repo', 1],
      ]
    )
    expect(
      spaceDeviceProjects(shared).map((group) => [group.device.name, group.folders.length])
    ).toEqual([
      ['desktop', 1],
      ['laptop', 1],
    ])
  })

  it('keeps the draft harness when the folder has it', () => {
    const [desktop, laptop] = projectFolders(shared, shared.projects[0]!)
    expect(folderLocation(desktop!, { harnessID: 'pi' })?.id).toBe('a2')
    expect(folderLocation(laptop!, { harnessID: 'pi' })?.id).toBe('a3')
  })

  it('keeps a draft on its own device and folder, with offline harnesses', () => {
    const thread = {
      projectID: 'a',
      harnessID: 'pi',
      location: { directory: '/repo' },
    } as ClaraThread
    const withOthers = space({
      a: [
        ...shared.projects[0]!.locations,
        location('a4', 'desktop', { harnessID: 'claude', online: false }),
        location('a5', 'desktop', { harnessID: 'gone', missing: true }),
        location('a6', 'desktop', { harnessID: 'unlinked', linked: false }),
        location('a7', 'desktop', { harnessID: 'elsewhere', directory: '/other' }),
      ],
    })
    expect(draftFolderLocations(withOthers, thread).map((item) => item.id)).toEqual([
      'a1',
      'a2',
      'a4',
    ])
  })
})
