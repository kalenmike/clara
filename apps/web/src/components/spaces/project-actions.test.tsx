import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type {
  ClaraHarnessConnection,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
} from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { ProjectActionsMenu } from '@/components/spaces/project-actions'
import { harnessesKeepingThreads } from '@/features/projects/project-removal'
import { projectFolders } from '@/features/projects/project-devices'

vi.mock('@clara/sdk-react', () => ({ useClaraConnection: () => ({ client: null }) }))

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

function renderMenu(locations: ClaraProjectLocation[], missing = false, others: ClaraSpace[] = []) {
  const queryClient = new QueryClient()
  const project = makeProject(locations)
  const space: ClaraSpace = {
    id: 's1',
    time: { created: 1, updated: 1, active: 1 },
    defaultProjectID: 'other',
    projects: [project],
  }
  queryClient.setQueryData(queryKeys.spaces, [space, ...others])
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <ProjectActionsMenu
        space={space}
        folder={projectFolders(space, project)[0]!}
        missing={missing}
      />
    </QueryClientProvider>
  )
}

describe('ProjectActionsMenu', () => {
  it('offers rename, default, relink, remove, and delete on one device', () => {
    const html = renderMenu([makeLocation('a')])
    for (const text of [
      'Rename…',
      'Make Space default',
      'Relink folder…',
      'Remove from Clara…',
      'Delete project',
    ]) {
      expect(html).toContain(text)
    }
    expect(html).not.toContain('Use this device by default')
    expect(html).not.toContain('Remove entire project')
  })

  it('separates the device from the whole project when it is on several', () => {
    const html = renderMenu([
      makeLocation('a', { hostID: 'desktop', harnessHost: { hostname: 'desktop' } }),
      makeLocation('b', { hostID: 'laptop' }),
    ])
    for (const text of [
      'Use this device by default',
      'Remove from desktop…',
      'Remove entire project…',
    ]) {
      expect(html).toContain(text)
    }
  })

  it('offers a move only when there is another active space', () => {
    const other: ClaraSpace = {
      id: 's2',
      time: { created: 1, updated: 1, active: 1 },
      projects: [],
    }
    expect(renderMenu([makeLocation('a')], false, [other])).toContain('Move to another Space…')
    expect(renderMenu([makeLocation('a')])).not.toContain('Move to another Space…')
    const archived = { ...other, time: { ...other.time, archived: 2 } }
    expect(renderMenu([makeLocation('a')], false, [archived])).not.toContain('Move to another')
  })

  it('offers relinking beside the menu when the folder is missing', () => {
    const relinkButton = />Relink<\/button>/
    expect(renderMenu([makeLocation('a')], true)).toMatch(relinkButton)
    expect(renderMenu([makeLocation('a')])).not.toMatch(relinkButton)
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
