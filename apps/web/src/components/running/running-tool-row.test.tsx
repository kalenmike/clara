import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraRunningHarness, ClaraRunningTool } from '@clara/api-contract'
import { RunningToolRow } from './running-tool-row'

const harnesses: ClaraRunningHarness[] = [
  {
    harnessID: 'harness-a',
    kind: 'opencode',
    label: 'Dev box',
    host: 'dev-box · SSH',
    online: true,
    ok: true,
    createdAt: 1,
  },
]

const tool: ClaraRunningTool = {
  id: 'cmd-1',
  harnessID: 'harness-a',
  thread: {
    id: 'thread-1',
    title: 'Fix the build',
    harnessProjectID: 'hp',
    spaceID: 'space-1',
    projectID: 'project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    location: { directory: '/repo' },
  },
  name: 'bash',
  kind: 'command',
  status: 'running',
  command: 'pnpm test --watch',
  startedAt: 1_000,
  updatedAt: 1_000,
}

function render(
  item: ClaraRunningTool,
  options: { online?: boolean; harnesses?: ClaraRunningHarness[] } = {}
): string {
  const list =
    options.harnesses ??
    (options.online === false ? [{ ...harnesses[0]!, online: false }] : harnesses)
  return renderToStaticMarkup(
    <MemoryRouter>
      <ul>
        <RunningToolRow tool={item} harnesses={list} now={5_000} />
      </ul>
    </MemoryRouter>
  )
}

describe('RunningToolRow', () => {
  it('marks background work and leaves foreground calls unmarked', () => {
    expect(render({ ...tool, background: true })).toContain('Background')
    expect(render(tool)).not.toContain('Background')
  })

  it('shows the command, elapsed time, harness host, and Thread link', () => {
    const html = render(tool)

    expect(html).toContain('pnpm test --watch')
    expect(html).toContain('4.0s')
    expect(html).toContain('Dev box · dev-box · SSH')
    expect(html).toContain('href="/s/space-1/t/thread-1"')
    expect(html).toContain('Running')
  })

  it('prefers the hostInfo summary over the legacy host when both are present', () => {
    const html = render(tool, {
      harnesses: [
        {
          ...harnesses[0]!,
          host: 'legacy-host',
          hostInfo: { hostname: 'build-box', installMethod: 'ssh' },
        },
      ],
    })

    expect(html).toContain('Dev box · build-box · SSH')
    expect(html).not.toContain('legacy-host')
  })

  it('marks approvals as waiting and offline rows as last known', () => {
    const waiting = render({ ...tool, status: 'waiting' })
    expect(waiting).toContain('Waiting for approval')

    const offline = render({ ...tool, status: 'running' }, { online: false })
    expect(offline).toContain('Last known running')
  })

  it('labels rows owned by subagent Threads without labelling forks', () => {
    const childThread = { ...tool.thread, parentID: 'parent-1' }
    const command = render({ ...tool, thread: childThread })
    expect(command).toContain('Subagent')

    const toolCall = render({
      ...tool,
      kind: 'tool',
      name: 'edit',
      command: undefined,
      summary: 'src/a.ts',
      thread: childThread,
    })
    expect(toolCall).toContain('Subagent')

    const fork = render({
      ...tool,
      thread: {
        ...childThread,
        fork: { threadID: 'parent-1', boundary: { type: 'before', messageID: 'm1' } },
      },
    })
    expect(fork).not.toContain('Subagent')
  })
})
