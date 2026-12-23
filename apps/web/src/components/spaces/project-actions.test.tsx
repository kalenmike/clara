import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type {
  ClaraHarnessConnection,
  ClaraProject,
  ClaraProjectLocation,
} from '@clara/api-contract'
import { ProjectActionsMenu } from '@/components/spaces/project-actions'
import { harnessesKeepingThreads } from '@/features/projects/project-removal'
import { locationDraft, locationEdit } from '@/features/projects/location-edits'

vi.mock('@clara/ui/components/dropdown-menu', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    DropdownMenu: Box,
    DropdownMenuTrigger: Box,
    DropdownMenuContent: Box,
    DropdownMenuItem: Box,
    DropdownMenuLabel: Box,
    DropdownMenuSeparator: () => <hr />,
  }
})

function makeLocation(id: string, overrides: Partial<ClaraProjectLocation> = {}) {
  return {
    id,
    projectID: 'p1',
    harnessID: id,
    harnessKind: 'opencode',
    harnessLabel: `Harness ${id}`,
    online: true,
    directory: '/work/app',
    harnessProjectIDs: ['hp'],
    linked: true,
    ...overrides,
  } satisfies ClaraProjectLocation
}

function makeProject(locations: ClaraProjectLocation[]): ClaraProject {
  return {
    id: 'p1',
    spaceID: 's1',
    canonical: '/work/app',
    time: { created: 1, updated: 1 },
    locations,
  }
}

function makeHarness(harnessID: string, canDelete: boolean): ClaraHarnessConnection {
  return {
    harnessID,
    kind: 'opencode',
    label: harnessID,
    online: true,
    capabilities: { projects: { delete: canDelete } },
  }
}

describe('ProjectActionsMenu', () => {
  it('offers rename, edit, remove, and delete for a single location', () => {
    const html = renderToStaticMarkup(
      <ProjectActionsMenu project={makeProject([makeLocation('a')])} />
    )

    expect(html).toContain('Actions for app')
    for (const text of ['Rename…', 'Edit locations…', 'Remove from Clara…', 'Delete project']) {
      expect(html).toContain(text)
    }
    expect(html).not.toContain('Entire project')
  })

  it('lists each harness when a project has several locations', () => {
    const html = renderToStaticMarkup(
      <ProjectActionsMenu project={makeProject([makeLocation('a'), makeLocation('b')])} />
    )

    for (const text of ['Harness a', 'Harness b', 'Entire project…']) expect(html).toContain(text)
  })
})

describe('harnessesKeepingThreads', () => {
  it('names offline harnesses and adapters without project delete', () => {
    const project = makeProject([
      makeLocation('deletes'),
      makeLocation('unsupported'),
      makeLocation('offline', { online: false }),
    ])

    expect(
      harnessesKeepingThreads(project, [
        makeHarness('deletes', true),
        makeHarness('unsupported', false),
        makeHarness('offline', true),
      ])
    ).toEqual(['Harness unsupported', 'Harness offline'])
  })
})

describe('locationEdit', () => {
  const location = makeLocation('a', { label: 'Main' })

  it('returns only the changed fields', () => {
    const draft = locationDraft(location)
    expect(locationEdit(location, draft)).toBeUndefined()
    expect(locationEdit(location, { ...draft, label: ' ' })).toEqual({
      locationID: 'a',
      label: null,
    })
    expect(locationEdit(location, { ...draft, directory: ' /work/new ' })).toEqual({
      locationID: 'a',
      directory: '/work/new',
    })
  })
})
