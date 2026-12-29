import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraProject, ClaraThread } from '@clara/api-contract'
import { SidebarProjectGroup } from '@/components/layout/sidebar-project-group'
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

function render(
  group: ThreadProjectGroup,
  options: {
    open?: boolean
    showAdd: boolean
    addDisabled?: boolean
    children?: ReactNode
  }
) {
  return renderToStaticMarkup(
    <SidebarProjectGroup
      group={group}
      open={options.open ?? true}
      onOpenChange={() => undefined}
      showAdd={options.showAdd}
      addDisabled={options.addDisabled ?? false}
      onAddThread={() => undefined}
    >
      {options.children}
    </SidebarProjectGroup>
  )
}

describe('SidebarProjectGroup', () => {
  it('shows the project label with its count immediately after it', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [thread] },
      { showAdd: false }
    )

    const label = html.indexOf('Doggyfood')
    const count = html.indexOf('>1<')

    expect(label).toBeGreaterThan(-1)
    expect(count).toBeGreaterThan(label)
  })

  it('hides the count when a group has no threads', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [] },
      { showAdd: false }
    )

    expect(html).not.toContain('>0<')
  })

  it('renders the project heading as a shared group section trigger', () => {
    const open = render(
      { key: project.id, project, label: 'Doggyfood', threads: [thread] },
      { open: true, showAdd: false }
    )
    const closed = render(
      { key: project.id, project, label: 'Doggyfood', threads: [thread] },
      { open: false, showAdd: false }
    )

    expect(open).toContain('data-slot="sidebar-section"')
    expect(open).toContain('data-variant="group"')
    expect(open).toContain(`title="${project.canonical}"`)
    expect(open).toContain('aria-expanded="true"')
    expect(closed).toContain('aria-expanded="false"')
  })

  it('shows a visible New thread button when the section asks for one', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [thread] },
      { showAdd: true }
    )

    expect(html).toContain('aria-label="New thread in Doggyfood"')
    expect(html).toContain('data-variant="ghost"')
    expect(html).not.toContain('disabled=""')
  })

  it('disables the action when no location can start a thread', () => {
    const html = render(
      { key: project.id, project, label: 'Doggyfood', threads: [thread] },
      { showAdd: true, addDisabled: true }
    )

    expect(html).toContain('No online location for Doggyfood')
    expect(html).toContain('disabled=""')
  })

  it('does not offer an action for an unresolved group', () => {
    const html = render(
      { key: 'other', project: null, label: 'Other', threads: [thread] },
      { showAdd: true }
    )

    expect(html).not.toContain('New thread in')
  })
})
