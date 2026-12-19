import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraSpace, ClaraThread } from '@clara/api-contract'
import type { RunningDevice, RunningThreadItem } from '@/features/running/running-tools'
import { RunningThreadRow } from './running-thread-row'

const device: RunningDevice = {
  key: 'host:build-box:ssh',
  hostname: 'build-box',
  normalizedHostname: 'build-box',
  connectionType: 'ssh',
  status: 'online',
  harnesses: [],
  isHubMachine: false,
  isLocalMachine: false,
}

const thread: ClaraThread = {
  id: 'thread-1',
  title: 'Fix the build',
  harnessProjectID: 'hp',
  spaceID: 's1',
  projectID: 'p1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1_000, updated: 1_000 },
  location: { directory: '/repo' },
}

const spacesByID = new Map<string, ClaraSpace>([
  [
    's1',
    {
      id: 's1',
      name: 'Clara',
      time: { created: 1, updated: 2, active: 3 },
      projects: [
        {
          id: 'p1',
          spaceID: 's1',
          canonical: '/repo',
          name: 'Repo',
          time: { created: 1, updated: 2 },
          locations: [],
        },
      ],
    },
  ],
])

function render(overrides: Partial<RunningThreadItem> = {}): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ul>
        <RunningThreadRow
          item={{ harnessID: 'harness-a', thread, device, isSubagent: false, ...overrides }}
          spacesByID={spacesByID}
          now={5_000}
        />
      </ul>
    </MemoryRouter>
  )
}

describe('RunningThreadRow', () => {
  it('links the title and shows the running indicator and device context', () => {
    const html = render()

    expect(html).toContain('Fix the build')
    expect(html).toContain('href="/s/s1/t/thread-1"')
    expect(html).toContain('Running')
    expect(html).toContain('4.0s')
    expect(html).toContain('animate-spin')
    expect(html).toContain('build-box · Clara · Repo')
    expect(html).not.toContain('Subagent')
  })

  it('falls back to an untitled label when the Thread has no title', () => {
    const html = render({ thread: { ...thread, title: undefined, spaceID: undefined } })

    expect(html).toContain('Untitled thread')
    expect(html).toContain('build-box')
    expect(html).not.toContain('href=')
  })

  it('shows an explicit Subagent chip for delegated child Threads', () => {
    const html = render({
      thread: { ...thread, parentID: 'parent-1' },
      isSubagent: true,
    })

    expect(html).toContain('Subagent')
  })

  it('does not label forks as subagents', () => {
    const html = render({
      thread: {
        ...thread,
        parentID: 'parent-1',
        fork: { threadID: 'parent-1', boundary: { type: 'before', messageID: 'm1' } },
      },
      isSubagent: false,
    })

    expect(html).not.toContain('Subagent')
  })
})
