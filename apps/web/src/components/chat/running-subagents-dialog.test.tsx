import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { RunningSubagentList } from '@/components/chat/running-subagents-dialog'

const CHILD = {
  id: 'child-1',
  title: 'Explore auth',
  agent: 'explore',
  spaceID: 'space-1',
  time: { created: Date.now(), updated: Date.now() },
} as ClaraThread

function render(
  subagents: readonly ClaraThread[],
  active: Record<string, boolean> = {},
  signals: ReadonlyMap<string, ThreadMailboxSignals> = new Map()
) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <RunningSubagentList
        subagents={subagents}
        spaceID="space-1"
        active={active}
        signals={signals}
      />
    </MemoryRouter>
  )
}

describe('RunningSubagentList', () => {
  it('links a running child to its thread', () => {
    const html = render([CHILD], { 'child-1': true })

    expect(html).toContain('Explore auth')
    expect(html).toContain('explore')
    expect(html).toContain('href="/s/space-1/t/child-1"')
  })

  it('lists every running child', () => {
    const html = render(
      [CHILD, { ...CHILD, id: 'child-2', title: 'Review tests' } as ClaraThread],
      { 'child-1': true, 'child-2': true }
    )

    expect(html).toContain('Explore auth')
    expect(html).toContain('Review tests')
    expect(html).toContain('href="/s/space-1/t/child-2"')
  })

  it('explains an empty list after the runs settle', () => {
    const html = render([])

    expect(html).toContain('No sub-agents are running.')
    expect(html).not.toContain('href=')
  })
})
