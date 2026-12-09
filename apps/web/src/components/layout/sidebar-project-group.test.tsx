import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraProject, ClaraThread } from '@clara/api-contract'
import { SidebarProjectGroupHeader } from '@/components/layout/sidebar-project-group'
import type { ThreadProjectGroup } from '@/features/threads/thread-project-groups'

const project: ClaraProject = {
  id: 'project-1',
  spaceID: 'space-1',
  canonical: '/work/doggyfood',
  name: 'Doggyfood',
  time: { created: 0, updated: 0 },
  locations: [],
}

const thread: ClaraThread = {
  id: 'thread-1',
  harnessProjectID: 'harness-project-1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
  location: { directory: '/work/doggyfood' },
}

function render(group: ThreadProjectGroup, options: { showAdd: boolean; addDisabled?: boolean }) {
  return renderToStaticMarkup(
    <SidebarProjectGroupHeader
      group={group}
      showAdd={options.showAdd}
      addDisabled={options.addDisabled ?? false}
      onAddThread={() => undefined}
    />
  )
}

describe('SidebarProjectGroupHeader', () => {
  it('shows the project label and row count', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [thread] },
      {
        showAdd: false,
      }
    )

    expect(html).toContain('Doggyfood')
    expect(html).toContain('>1<')
  })

  it('shows a New thread action when the section asks for one', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [] },
      {
        showAdd: true,
      }
    )

    expect(html).toContain('aria-label="New thread in Doggyfood"')
    expect(html).not.toContain('disabled=""')
  })

  it('disables the action when no location can start a thread', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [] },
      {
        showAdd: true,
        addDisabled: true,
      }
    )

    expect(html).toContain('No online location for Doggyfood')
    expect(html).toContain('disabled=""')
  })

  it('does not offer an action for an unresolved group', () => {
    const html = render(
      { key: 'other', project: null, label: 'Other', threads: [] },
      {
        showAdd: true,
      }
    )

    expect(html).not.toContain('New thread in')
  })
})
