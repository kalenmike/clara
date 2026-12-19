import { describe, expect, it } from 'vitest'
import type {
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraRunningToolsResponse,
} from '@clara/api-contract'
import {
  countRunningCommands,
  groupRunningTools,
  runningThreadPath,
  runningToolStatusLabel,
  selectRunningTools,
} from './running-tools'

const harness = (harnessID: string, online = true): ClaraRunningHarness => ({
  harnessID,
  kind: 'opencode',
  label: harnessID,
  online,
  ok: online,
  createdAt: 1,
})

function tool(
  id: string,
  overrides: {
    kind?: ClaraRunningTool['kind']
    status?: ClaraRunningTool['status']
    harnessID?: string
    spaceID?: string
    projectID?: string
    startedAt?: number
  } = {}
): ClaraRunningTool {
  const kind = overrides.kind ?? 'command'
  return {
    id,
    harnessID: overrides.harnessID ?? 'harness-a',
    thread: {
      id: `thread-${id}`,
      title: `Thread ${id}`,
      harnessProjectID: 'hp',
      spaceID: overrides.spaceID ?? 's1',
      projectID: overrides.projectID ?? 'p1',
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
      location: { directory: '/repo' },
    },
    name: kind === 'command' ? 'bash' : 'edit',
    kind,
    status: overrides.status ?? 'running',
    ...(kind === 'command' ? { command: `run ${id}` } : { summary: `src/${id}.ts` }),
    startedAt: overrides.startedAt ?? 100,
    updatedAt: 100,
  }
}

describe('running tool helpers', () => {
  it('counts only confirmed shell commands for the sidebar badge', () => {
    const response: ClaraRunningToolsResponse = {
      data: [
        tool('running'),
        tool('starting', { status: 'starting' }),
        tool('waiting', { status: 'waiting' }),
        tool('edit', { kind: 'tool' }),
        tool('offline', { harnessID: 'harness-b' }),
        tool('partial', { harnessID: 'harness-c' }),
      ],
      harnesses: [
        harness('harness-a'),
        harness('harness-b', false),
        { ...harness('harness-c'), ok: false },
      ],
    }

    expect(countRunningCommands(response)).toBe(2)
    expect(countRunningCommands(undefined)).toBe(0)
  })

  it('filters by scope and tool kind, then separates approvals from active work', () => {
    const data = [
      tool('command', { startedAt: 200 }),
      tool('edit', { kind: 'tool', startedAt: 100 }),
      tool('waiting', { status: 'waiting', startedAt: 150 }),
      tool('other-space', { spaceID: 's2', startedAt: 50 }),
    ]

    const commands = selectRunningTools(data, { spaceID: 's1', includeTools: false })
    expect(commands.active.map((item) => item.id)).toEqual(['command'])
    expect(commands.waiting.map((item) => item.id)).toEqual(['waiting'])

    const all = selectRunningTools(data, { spaceID: 's1', includeTools: true })
    expect(all.active.map((item) => item.id)).toEqual(['command', 'edit'])
  })

  it('groups by Space and Project in requested Space order', () => {
    const groups = groupRunningTools(
      [
        tool('b', { spaceID: 's2', projectID: 'p2' }),
        tool('a', { spaceID: 's1', projectID: 'p1' }),
        tool('c', { spaceID: 's1', projectID: 'p1' }),
      ],
      ['s1', 's2']
    )

    expect(groups.map((group) => group.spaceID)).toEqual(['s1', 's2'])
    expect(groups[0]?.projects[0]?.items.map((item) => item.id)).toEqual(['a', 'c'])
    expect(groups[1]?.projects[0]?.items.map((item) => item.id)).toEqual(['b'])
  })

  it('builds encoded thread links and distinguishes last-known rows', () => {
    const item = tool('a b', { spaceID: 'space/1' })
    expect(runningThreadPath(item)).toBe('/s/space%2F1/t/thread-a%20b')
    expect(runningToolStatusLabel(item, false)).toBe('Last known running')
    expect(runningToolStatusLabel({ ...item, status: 'waiting' }, true)).toBe(
      'Waiting for approval'
    )
  })
})
