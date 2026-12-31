import { describe, expect, it } from 'vitest'
import type {
  ClaraCaseSummary,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpaceDevice,
  ClaraThread,
} from '@clara/api-contract'
import {
  buildThreadFilterOptions,
  createThreadFilterCondition,
  createThreadFilterGroup,
  emptyThreadFilter,
  filterThreads,
  parseThreadFilter,
  threadFilterConditionCount,
  threadFilterDeviceValue,
  threadFilterFromProjectFilter,
  threadFilterIsEmpty,
  threadFilterIsValid,
  threadFilterMatches,
  threadFilterOperatorsForField,
  type ThreadFilter,
  type ThreadFilterCondition,
  type ThreadFilterContext,
  type ThreadFilterField,
  type ThreadFilterNode,
} from './thread-filter'

function makeLocation(input: {
  id: string
  projectID: string
  harnessID?: string
  harnessKind?: string
  harnessLabel?: string
  hostID?: string
  directory?: string
}): ClaraProjectLocation {
  const harnessID = input.harnessID ?? 'harness-opencode'
  const directory = input.directory ?? `/work/${input.id}`
  return {
    id: input.id,
    projectID: input.projectID,
    harnessID,
    harnessKind: input.harnessKind ?? 'opencode',
    harnessLabel: input.harnessLabel ?? 'OpenCode',
    ...(input.hostID ? { hostID: input.hostID } : {}),
    online: true,
    directory,
    canonical: directory,
    harnessProjectIDs: [`harness-project-${input.id}`],
    linked: true,
  }
}

function makeProject(input: {
  id: string
  name?: string
  locations: ClaraProjectLocation[]
}): ClaraProject {
  return {
    id: input.id,
    spaceID: 'space-1',
    canonical: input.locations[0]?.canonical ?? '/work',
    ...(input.name ? { name: input.name } : {}),
    time: { created: 0, updated: 0 },
    locations: input.locations,
  }
}

function makeDevice(input: {
  hostID: string
  name: string
  type?: ClaraSpaceDevice['type']
  harnesses?: ClaraSpaceDevice['harnesses']
}): ClaraSpaceDevice {
  return {
    hostID: input.hostID,
    name: input.name,
    type: input.type ?? 'local',
    online: true,
    harnesses: input.harnesses ?? [],
  }
}

function makeCase(input: { id: string; name: string; closedAt?: number }): ClaraCaseSummary {
  return {
    id: input.id,
    spaceID: 'space-1',
    name: input.name,
    description: '',
    createdBy: { kind: 'human', id: 'owner', name: 'Owner' },
    createdAt: 1,
    updatedAt: 2,
    ...(input.closedAt !== undefined ? { closedAt: input.closedAt } : {}),
    explicitThreadCount: 0,
    threadCount: 0,
    logCount: 0,
  }
}

function makeThread(input: {
  id: string
  projectID?: string
  harnessID?: string
  caseID?: string
  directory?: string
}): ClaraThread {
  return {
    id: input.id,
    ...(input.projectID ? { projectID: input.projectID } : {}),
    ...(input.harnessID ? { harnessID: input.harnessID } : {}),
    ...(input.caseID ? { caseID: input.caseID } : {}),
    harnessProjectID: 'harness-project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 0 },
    location: { directory: input.directory ?? '/work/main' },
  }
}

const alphaLocation = makeLocation({
  id: 'loc-alpha',
  projectID: 'project-alpha',
  harnessID: 'harness-opencode',
  harnessKind: 'opencode',
  harnessLabel: 'OpenCode',
  hostID: 'host-a',
  directory: '/work/alpha',
})
const betaLocation = makeLocation({
  id: 'loc-beta',
  projectID: 'project-beta',
  harnessID: 'harness-claude',
  harnessKind: 'claude',
  harnessLabel: 'Claude Code',
  hostID: 'host-b',
  directory: '/work/beta',
})
const projects = [
  makeProject({ id: 'project-alpha', name: 'Alpha', locations: [alphaLocation] }),
  makeProject({ id: 'project-beta', locations: [betaLocation] }),
]
const devices = [
  makeDevice({
    hostID: 'host-a',
    name: 'Laptop',
    type: 'local',
    harnesses: [
      { harnessID: 'harness-opencode', kind: 'opencode', label: 'OpenCode', online: true },
    ],
  }),
  makeDevice({
    hostID: 'host-b',
    name: 'Build box',
    type: 'ssh',
    harnesses: [
      { harnessID: 'harness-claude', kind: 'claude', label: 'Claude Code', online: true },
    ],
  }),
]
const cases = [
  makeCase({ id: 'case-open', name: 'Open work' }),
  makeCase({ id: 'case-closed', name: 'Finished work', closedAt: 123 }),
]
const locations = [alphaLocation, betaLocation]
const context: ThreadFilterContext = { projects, locations, devices, cases }

const alphaThread = makeThread({
  id: 't-alpha',
  projectID: 'project-alpha',
  harnessID: 'harness-opencode',
  caseID: 'case-open',
  directory: '/work/alpha',
})
const betaThread = makeThread({
  id: 't-beta',
  projectID: 'project-beta',
  harnessID: 'harness-claude',
  caseID: 'case-closed',
  directory: '/work/beta',
})
const locatedThread = makeThread({
  id: 't-located',
  harnessID: 'harness-opencode',
  directory: '/work/alpha',
})
const ghostThread = makeThread({
  id: 't-ghost',
  harnessID: 'harness-missing',
  directory: '/work/missing',
})
const threads = [alphaThread, betaThread, locatedThread, ghostThread]

function cond(
  id: string,
  field: ThreadFilterField,
  operator: ThreadFilterCondition['operator'],
  values: string[] = []
): ThreadFilterCondition {
  return createThreadFilterCondition({ id, field, operator, values })
}

function group(
  id: string,
  match: ThreadFilter['match'],
  children: ThreadFilterNode[]
): ThreadFilter {
  return createThreadFilterGroup({ id, match, children })
}

describe('thread filter node helpers', () => {
  it('creates blank conditions and groups with distinct IDs', () => {
    const first = createThreadFilterCondition()
    const second = createThreadFilterCondition('case')
    const third = createThreadFilterGroup('any')
    const fourth = emptyThreadFilter()

    expect(first).toMatchObject({
      type: 'condition',
      field: 'project',
      operator: 'in',
      values: [],
    })
    expect(second).toMatchObject({ type: 'condition', field: 'case', operator: 'in' })
    expect(third).toMatchObject({ type: 'group', match: 'any', children: [] })
    expect(fourth).toMatchObject({ type: 'group', match: 'all', children: [] })
    expect(new Set([first.id, second.id, third.id, fourth.id]).size).toBe(4)
  })

  it('lists field operators, with has and none only for Cases', () => {
    expect(threadFilterOperatorsForField('project')).toEqual(['in', 'not-in'])
    expect(threadFilterOperatorsForField('harness')).toEqual(['in', 'not-in'])
    expect(threadFilterOperatorsForField('device')).toEqual(['in', 'not-in'])
    expect(threadFilterOperatorsForField('case')).toEqual(['in', 'not-in', 'has', 'none'])
  })

  it('counts conditions recursively and treats empty expressions as empty', () => {
    const filter = group('root', 'all', [
      cond('c1', 'project', 'in', ['project-alpha']),
      group('inner', 'any', [
        cond('c2', 'case', 'has'),
        group('deep', 'all', [cond('c3', 'harness', 'in', ['opencode'])]),
      ]),
    ])

    expect(threadFilterConditionCount(filter)).toBe(3)
    expect(threadFilterIsEmpty(filter)).toBe(false)
    expect(threadFilterConditionCount(emptyThreadFilter())).toBe(0)
    expect(threadFilterIsEmpty(emptyThreadFilter())).toBe(true)
    expect(threadFilterIsEmpty(null)).toBe(true)
  })
})

describe('thread filter validity', () => {
  it('accepts complete recursive expressions and has/none without values', () => {
    const filter = group('root', 'all', [
      cond('project', 'project', 'in', ['project-alpha']),
      group('inner', 'any', [cond('case-has', 'case', 'has'), cond('case-none', 'case', 'none')]),
    ])

    expect(threadFilterIsValid(filter)).toBe(true)
  })

  it('rejects empty groups, empty roots, incomplete membership, and wrong operators', () => {
    expect(threadFilterIsValid(emptyThreadFilter())).toBe(false)
    expect(threadFilterIsValid(null)).toBe(false)
    expect(
      threadFilterIsValid(
        group('root', 'all', [
          cond('empty', 'project', 'in', []),
          cond('blank', 'harness', 'not-in', [' ']),
        ])
      )
    ).toBe(false)
    expect(
      threadFilterIsValid({
        type: 'group',
        id: 'root',
        match: 'all',
        children: [group('empty-child', 'any', [])],
      })
    ).toBe(false)
    expect(
      threadFilterIsValid({
        type: 'group',
        id: 'root',
        match: 'all',
        children: [cond('bad-operator', 'project', 'has')],
      })
    ).toBe(false)
  })
})

describe('thread filter evaluation', () => {
  it('keeps every thread for an absent or empty filter without mutating inputs', () => {
    const originalFilter = emptyThreadFilter()
    const originalThreads = [...threads]

    expect(filterThreads(threads, null, context)).toEqual(threads)
    expect(filterThreads(threads, emptyThreadFilter(), context)).toEqual(threads)
    expect(filterThreads(threads, emptyThreadFilter(), context)).not.toBe(threads)
    expect(threadFilterMatches(alphaThread, null, context)).toBe(true)
    expect(threadFilterMatches(ghostThread, emptyThreadFilter(), context)).toBe(true)
    expect(threads).toEqual(originalThreads)
    expect(emptyThreadFilter()).not.toBe(originalFilter)
  })

  it('combines two child groups under an all root', () => {
    const filter = group('root', 'all', [
      group('branch-alpha', 'any', [cond('project-in', 'project', 'in', ['project-alpha'])]),
      group('branch-case', 'any', [cond('case-has', 'case', 'has')]),
    ])

    expect(filterThreads(threads, filter, context).map((thread) => thread.id)).toEqual(['t-alpha'])
  })

  it('combines child groups under an any root with mixed AND and OR semantics', () => {
    const filter = group('root', 'any', [
      group('branch-one', 'all', [
        cond('project-in', 'project', 'in', ['project-alpha']),
        cond('case-has', 'case', 'has'),
      ]),
      group('branch-two', 'all', [
        cond('harness-claude', 'harness', 'in', ['claude']),
        cond('case-none', 'case', 'none'),
      ]),
    ])

    expect(filterThreads(threads, filter, context).map((thread) => thread.id)).toEqual(['t-alpha'])

    const betaNone = makeThread({
      id: 't-beta-none',
      projectID: 'project-beta',
      harnessID: 'harness-claude',
      directory: '/work/beta',
    })
    expect(
      filterThreads([...threads, betaNone], filter, context).map((thread) => thread.id)
    ).toEqual(['t-alpha', 't-beta-none'])
  })

  it('evaluates nested groups recursively', () => {
    const filter = group('root', 'all', [
      group('level-one', 'any', [
        group('level-two', 'all', [
          cond('project-alpha', 'project', 'in', ['project-alpha']),
          cond('harness-opencode', 'harness', 'in', ['opencode']),
        ]),
        group('level-two-other', 'all', [
          cond('project-beta', 'project', 'in', ['project-beta']),
          cond('device-build', 'device', 'in', ['ssh:Build box']),
        ]),
      ]),
      cond('not-closed-case', 'case', 'not-in', ['case-closed']),
    ])

    expect(filterThreads(threads, filter, context).map((thread) => thread.id)).toEqual([
      't-alpha',
      't-located',
    ])

    const onlyBeta = group('root', 'any', [
      group('nested', 'all', [
        cond('project-beta', 'project', 'in', ['project-beta']),
        group('inner', 'any', [cond('harness-claude', 'harness', 'in', ['claude'])]),
      ]),
    ])
    expect(filterThreads(threads, onlyBeta, context).map((thread) => thread.id)).toEqual(['t-beta'])
  })

  it('evaluates project membership through the thread project or its location', () => {
    const inAlpha = group('root', 'all', [cond('project-in', 'project', 'in', ['project-alpha'])])
    const notAlpha = group('root', 'all', [
      cond('project-not-in', 'project', 'not-in', ['project-alpha']),
    ])

    expect(filterThreads(threads, inAlpha, context).map((thread) => thread.id)).toEqual([
      't-alpha',
      't-located',
    ])
    expect(filterThreads(threads, notAlpha, context).map((thread) => thread.id)).toEqual([
      't-beta',
      't-ghost',
    ])
  })

  it('resolves harness kinds through locations and device harness records', () => {
    const inClaude = group('root', 'all', [cond('h', 'harness', 'in', ['claude'])])
    expect(filterThreads(threads, inClaude, context).map((thread) => thread.id)).toEqual(['t-beta'])

    const deviceOnlyContext: ThreadFilterContext = {
      ...context,
      devices: [
        ...devices,
        makeDevice({
          hostID: 'host-c',
          name: 'Pi box',
          type: 'docker',
          harnesses: [{ harnessID: 'harness-pi', kind: 'pi', label: 'Pi', online: true }],
        }),
      ],
    }
    const piThread = makeThread({
      id: 't-pi',
      harnessID: 'harness-pi',
      directory: '/work/pi',
    })
    const inPi = group('root', 'all', [cond('h-pi', 'harness', 'in', ['pi'])])
    expect(filterThreads([piThread, ...threads], inPi, deviceOnlyContext).map((t) => t.id)).toEqual(
      ['t-pi']
    )

    const notClaude = group('root', 'all', [cond('h-not', 'harness', 'not-in', ['claude'])])
    expect(filterThreads(threads, notClaude, context).map((thread) => thread.id)).toEqual([
      't-alpha',
      't-located',
      't-ghost',
    ])
  })

  it('resolves devices by a stable type/name value rather than hostID', () => {
    const localFilter = group('root', 'all', [cond('d', 'device', 'in', ['local:Laptop'])])
    expect(filterThreads(threads, localFilter, context).map((thread) => thread.id)).toEqual([
      't-alpha',
      't-located',
    ])

    const renamedHostContext: ThreadFilterContext = {
      ...context,
      locations: [{ ...alphaLocation, hostID: 'host-a-new' }, betaLocation],
      devices: [{ ...devices[0]!, hostID: 'host-a-new' }, devices[1]!],
    }
    expect(
      filterThreads(threads, localFilter, renamedHostContext).map((thread) => thread.id)
    ).toEqual(['t-alpha', 't-located'])

    const sameNameDeviceContext: ThreadFilterContext = {
      ...context,
      locations: [
        alphaLocation,
        { ...alphaLocation, id: 'loc-other-laptop', hostID: 'host-c', directory: '/work/other' },
        betaLocation,
      ],
      devices: [
        ...devices,
        makeDevice({ hostID: 'host-c', name: 'Laptop', type: 'local' }),
        makeDevice({ hostID: 'host-d', name: 'Laptop', type: 'local' }),
      ],
    }
    const otherLaptop = makeThread({
      id: 't-other-laptop',
      projectID: 'project-alpha',
      harnessID: 'harness-opencode',
      directory: '/work/other',
    })
    expect(
      filterThreads([...threads, otherLaptop], localFilter, sameNameDeviceContext).map(
        (thread) => thread.id
      )
    ).toEqual(['t-alpha', 't-located', 't-other-laptop'])

    const notLocal = group('root', 'all', [cond('d-not', 'device', 'not-in', ['local:Laptop'])])
    expect(filterThreads(threads, notLocal, context).map((thread) => thread.id)).toEqual([
      't-beta',
      't-ghost',
    ])
  })

  it('evaluates case in/not-in, has/none, and unresolved Cases', () => {
    const inOpen = group('root', 'all', [cond('c', 'case', 'in', ['case-open'])])
    expect(filterThreads(threads, inOpen, context).map((thread) => thread.id)).toEqual(['t-alpha'])

    const inClosed = group('root', 'all', [cond('c', 'case', 'in', ['case-closed'])])
    expect(filterThreads(threads, inClosed, context).map((thread) => thread.id)).toEqual(['t-beta'])

    const notOpen = group('root', 'all', [cond('c', 'case', 'not-in', ['case-open'])])
    expect(filterThreads(threads, notOpen, context).map((thread) => thread.id)).toEqual([
      't-beta',
      't-located',
      't-ghost',
    ])

    const hasCase = group('root', 'all', [cond('c', 'case', 'has')])
    expect(filterThreads(threads, hasCase, context).map((thread) => thread.id)).toEqual([
      't-alpha',
      't-beta',
    ])

    const noCase = group('root', 'all', [cond('c', 'case', 'none')])
    expect(filterThreads(threads, noCase, context).map((thread) => thread.id)).toEqual([
      't-located',
      't-ghost',
    ])
  })
})

describe('thread filter legacy migration', () => {
  it('turns null into no filter and an empty list into no filter', () => {
    expect(threadFilterFromProjectFilter(null)).toBeNull()
    expect(threadFilterFromProjectFilter([])).toBeNull()
  })

  it('builds a root all with an any group holding one project in condition', () => {
    const migrated = threadFilterFromProjectFilter(['project-alpha', 'project-beta'])

    expect(migrated).not.toBeNull()
    expect(migrated?.match).toBe('all')
    expect(migrated?.children).toHaveLength(1)
    expect(migrated?.children[0]).toMatchObject({
      type: 'group',
      match: 'any',
      children: [
        {
          type: 'condition',
          field: 'project',
          operator: 'in',
          values: ['project-alpha', 'project-beta'],
        },
      ],
    })
    expect(threadFilterIsValid(migrated)).toBe(true)
    expect(threadFilterConditionCount(migrated)).toBe(1)
  })

  it('keeps only the selected legacy projects', () => {
    const migrated = threadFilterFromProjectFilter(['project-alpha'])
    const gammaLocation = makeLocation({
      id: 'loc-gamma',
      projectID: 'project-gamma',
      harnessID: 'harness-opencode',
      hostID: 'host-a',
      directory: '/work/gamma',
    })
    const gammaThread = makeThread({
      id: 't-gamma',
      projectID: 'project-gamma',
      harnessID: 'harness-opencode',
      directory: '/work/gamma',
    })
    const extraContext: ThreadFilterContext = {
      ...context,
      projects: [...projects, makeProject({ id: 'project-gamma', locations: [gammaLocation] })],
      locations: [...locations, gammaLocation],
    }

    expect(
      filterThreads([...threads, gammaThread], migrated, extraContext).map((t) => t.id)
    ).toEqual(['t-alpha', 't-located'])
  })
})

describe('thread filter parsing and sanitization', () => {
  it('round-trips a valid recursive filter and preserves unknown option IDs', () => {
    const filter = group('root', 'all', [
      cond('project', 'project', 'in', ['project-unknown']),
      group('nested', 'any', [
        cond('device', 'device', 'not-in', ['ssh:Build box']),
        group('deep', 'all', [cond('case', 'case', 'has')]),
      ]),
    ])

    const parsed = parseThreadFilter(JSON.parse(JSON.stringify(filter)) as unknown)
    expect(parsed).toEqual(filter)
    expect(parseThreadFilter(JSON.stringify(filter))).toEqual(filter)
  })

  it('rejects non-groups, empty roots, and bad operators or fields', () => {
    expect(parseThreadFilter(null)).toBeNull()
    expect(parseThreadFilter('not json')).toBeNull()
    expect(parseThreadFilter(42)).toBeNull()
    expect(parseThreadFilter({})).toBeNull()
    expect(
      parseThreadFilter({
        type: 'condition',
        id: 'c',
        field: 'project',
        operator: 'in',
        values: ['a'],
      })
    ).toBeNull()
    expect(parseThreadFilter({ type: 'group', id: 'g', match: 'some', children: [] })).toBeNull()
    expect(parseThreadFilter(emptyThreadFilter())).toBeNull()
    expect(
      parseThreadFilter({
        type: 'group',
        id: 'root',
        match: 'all',
        children: [
          { type: 'group', id: 'empty', match: 'any', children: [] },
          { type: 'condition', id: 'bad-field', field: 'space', operator: 'in', values: ['x'] },
          { type: 'condition', id: 'bad-op', field: 'project', operator: 'has', values: [] },
          { type: 'condition', id: 'empty-values', field: 'project', operator: 'in', values: [] },
        ],
      })
    ).toBeNull()
  })

  it('drops malformed and empty branches while keeping valid recursive groups', () => {
    const parsed = parseThreadFilter({
      type: 'group',
      id: 'root',
      match: 'all',
      extra: 'ignored',
      children: [
        {
          type: 'condition',
          id: 'valid',
          field: 'case',
          operator: 'has',
          values: ['ignored-value'],
        },
        {
          type: 'condition',
          id: 'bad',
          field: 'project',
          operator: 'contains',
          values: ['project-alpha'],
        },
        {
          type: 'group',
          id: 'empty-group',
          match: 'any',
          children: [
            { type: 'condition', id: 'bad-inner', field: 'case', operator: 'in', values: [] },
          ],
        },
        {
          type: 'group',
          id: 'kept',
          match: 'any',
          children: [
            {
              type: 'condition',
              id: 'dupes',
              field: 'project',
              operator: 'in',
              values: ['project-alpha', '', 'project-alpha', 3, 'project-beta'],
            },
          ],
        },
      ],
    })

    expect(parsed).not.toBeNull()
    expect(parsed?.children).toHaveLength(2)
    expect(parsed?.children[0]).toMatchObject({
      id: 'valid',
      field: 'case',
      operator: 'has',
      values: [],
    })
    expect(parsed?.children[1]).toMatchObject({
      type: 'group',
      id: 'kept',
      match: 'any',
      children: [
        {
          id: 'dupes',
          values: ['project-alpha', 'project-beta'],
        },
      ],
    })
    expect(threadFilterIsValid(parsed)).toBe(true)
  })

  it('replaces missing, duplicate, and unsafe node IDs with fresh unique IDs', () => {
    const parsed = parseThreadFilter({
      type: 'group',
      id: 'same',
      match: 'all',
      children: [
        {
          type: 'condition',
          id: 'same',
          field: 'project',
          operator: 'in',
          values: ['project-alpha'],
        },
        { type: 'condition', field: 'harness', operator: 'in', values: ['opencode'] },
        {
          type: 'condition',
          id: 'bad\u0000id',
          field: 'device',
          operator: 'in',
          values: ['local:Laptop'],
        },
        { type: 'condition', id: 'x'.repeat(201), field: 'case', operator: 'has' },
      ],
    })

    expect(parsed).not.toBeNull()
    const ids = [
      parsed!.id,
      ...parsed!.children.flatMap((child) =>
        child.type === 'condition'
          ? [child.id]
          : [child.id, ...child.children.map((node) => node.id)]
      ),
    ]
    expect(ids).toHaveLength(5)
    expect(new Set(ids).size).toBe(5)
    expect(ids.every((id) => id.trim().length > 0 && id.length <= 200)).toBe(true)
    expect(ids.some((id) => id.includes('\u0000'))).toBe(false)
    expect(parsed?.children[0]).toMatchObject({ id: 'same' })
  })
})

describe('thread filter options', () => {
  it('builds project, harness, device, and Case options deterministically', () => {
    const namedContext: ThreadFilterContext = {
      projects: [
        ...projects,
        makeProject({
          id: 'project-named',
          name: 'Named',
          locations: [makeLocation({ id: 'loc-named', projectID: 'project-named' })],
        }),
        projects[0]!,
      ],
      locations: [
        ...locations,
        makeLocation({
          id: 'loc-duplicate-harness',
          projectID: 'project-named',
          harnessID: 'harness-two',
          harnessKind: 'opencode',
          harnessLabel: 'Another OpenCode',
        }),
        makeLocation({
          id: 'loc-pi',
          projectID: 'project-named',
          harnessID: 'harness-device-pi',
          harnessKind: 'pi',
          harnessLabel: 'Pi',
        }),
      ],
      devices: [
        ...devices,
        makeDevice({
          hostID: 'host-a-duplicate',
          name: 'Laptop',
          type: 'local',
        }),
        makeDevice({
          hostID: 'host-peer',
          name: 'Peer',
          type: 'docker',
          harnesses: [{ harnessID: 'harness-pi-device', kind: 'pi', label: 'Pi', online: true }],
        }),
      ],
      cases: [...cases, cases[0]!],
    }

    const options = buildThreadFilterOptions(namedContext)

    expect(options.project).toEqual([
      { value: 'project-alpha', label: 'Alpha' },
      { value: 'project-beta', label: 'beta' },
      { value: 'project-named', label: 'Named' },
    ])
    expect(options.harness).toEqual([
      { value: 'opencode', label: 'OpenCode' },
      { value: 'claude', label: 'Claude Code' },
      { value: 'pi', label: 'Pi' },
    ])
    expect(options.device).toEqual([
      { value: 'local:Laptop', label: 'Laptop', description: 'local' },
      { value: 'ssh:Build box', label: 'Build box', description: 'ssh' },
      { value: 'docker:Peer', label: 'Peer', description: 'docker' },
    ])
    expect(options.case).toEqual([
      { value: 'case-open', label: 'Open work' },
      { value: 'case-closed', label: 'Finished work · Closed' },
    ])
  })

  it('uses a deterministic device key and does not persist hostID', () => {
    expect(threadFilterDeviceValue({ type: 'local', name: 'Laptop' })).toBe('local:Laptop')
    expect(threadFilterDeviceValue({ type: 'ssh', name: 'Build box' })).toBe('ssh:Build box')

    const filter = group('root', 'all', [cond('d', 'device', 'in', ['local:Laptop'])])
    expect(JSON.stringify(filter)).not.toContain('host-a')
    expect(threadFilterDeviceValue(devices[0]!)).toBe('local:Laptop')
  })
})
