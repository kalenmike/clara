import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraProject, ClaraSpace } from '@clara/api-contract'
import { MoveProjectDialog } from '@/components/spaces/move-project-dialog'
import { spaceHasFolder } from '@/features/projects/project-move'

vi.mock('@clara/sdk-react', () => ({ useClaraConnection: () => ({ client: null }) }))

vi.mock('@clara/ui/components/dialog', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: Box,
    DialogContent: Box,
    DialogDescription: Box,
    DialogFooter: Box,
    DialogHeader: Box,
    DialogTitle: Box,
  }
})

function makeProject(spaceID: string, directory = '/work/app', hostID = 'desktop'): ClaraProject {
  const id = `${spaceID}-project`
  return {
    id,
    spaceID,
    canonical: directory,
    name: 'App',
    time: { created: 1, updated: 1 },
    locations: [
      {
        id: `${id}-location`,
        projectID: id,
        harnessID: 'h1',
        harnessKind: 'opencode',
        harnessLabel: 'OpenCode',
        hostID,
        online: true,
        directory,
        harnessProjectIDs: ['hp'],
        linked: true,
      },
    ],
  }
}

function makeSpace(id: string, name: string, projects: ClaraProject[] = []): ClaraSpace {
  return { id, name, time: { created: 1, updated: 1, active: 1 }, projects }
}

const project = makeProject('local')
const source = makeSpace('local', 'Local', [project])
const empty = makeSpace('empty', 'Empty')
const shared = makeSpace('shared', 'Shared', [makeProject('shared')])

function renderDialog(initialTargetID?: string) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MoveProjectDialog
        project={project}
        source={source}
        targets={[empty, shared]}
        initialTargetID={initialTargetID}
        onClose={() => undefined}
      />
    </QueryClientProvider>
  )
}

describe('MoveProjectDialog', () => {
  it('says what moves and that a project can stay in several spaces', () => {
    const html = renderDialog()
    expect(html).toContain('Its Cases and threads move with it, and it leaves Local.')
    expect(html).toContain('A project can be in more than one Space.')
    expect(html).toContain('Already has this project')
    expect(html).not.toContain('will be combined')
  })

  it('warns only when the chosen space already has the folder', () => {
    expect(renderDialog('shared')).toContain('Shared already has this project')
    expect(renderDialog('empty')).not.toContain('will be combined')
  })
})

describe('spaceHasFolder', () => {
  it('compares folders on the same device only', () => {
    expect(spaceHasFolder(shared, project)).toBe(true)
    const laptop = makeSpace('x', 'X', [makeProject('x', '/work/app', 'laptop')])
    expect(spaceHasFolder(laptop, project)).toBe(false)
    expect(spaceHasFolder(empty, project)).toBe(false)
  })
})
