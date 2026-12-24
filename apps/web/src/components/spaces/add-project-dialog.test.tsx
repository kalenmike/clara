import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraHarnessConnection, ClaraProjectLocation, ClaraSpace } from '@clara/api-contract'
import { MergeProjectsDialog } from '@/components/spaces/merge-projects-dialog'
import { AddProjectDialog } from '@/components/spaces/add-project-dialog'

const spaceMocks = vi.hoisted(() => ({
  useHarnesses: vi.fn(),
  useAddProject: vi.fn(),
  useAvailableFolders: vi.fn(),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useHarnesses: spaceMocks.useHarnesses,
  useAddProject: spaceMocks.useAddProject,
  useAvailableFolders: spaceMocks.useAvailableFolders,
}))

vi.mock('@clara/ui/components/dialog', () => ({
  Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
    open === false ? null : <>{children}</>,
  DialogContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
}))

vi.mock('@clara/ui/components/select', () => ({
  Select: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children?: ReactNode }) => (
    <button type="button">{children}</button>
  ),
  SelectContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
}))

function makeHarness(overrides: Partial<ClaraHarnessConnection> = {}): ClaraHarnessConnection {
  return {
    harnessID: 'harness-1',
    hostID: 'laptop',
    kind: 'opencode',
    label: 'Laptop',
    online: true,
    capabilities: { directories: { list: true, create: true } },
    ...overrides,
  }
}

const location: ClaraProjectLocation = {
  id: 'location-1',
  projectID: 'project-1',
  harnessID: 'harness-1',
  harnessKind: 'opencode',
  harnessLabel: 'Laptop',
  online: true,
  directory: '/work',
  harnessProjectIDs: [],
  linked: true,
}

const space: ClaraSpace = {
  id: 'space-1',
  name: 'Clara',
  time: { created: 1, updated: 2, active: 3 },
  devices: [
    {
      hostID: 'laptop',
      name: 'work-laptop',
      type: 'local',
      online: true,
      harnesses: [{ harnessID: 'harness-1', kind: 'opencode', label: 'OpenCode', online: true }],
    },
  ],
  projects: [
    {
      id: 'project-1',
      spaceID: 'space-1',
      canonical: '/work',
      time: { created: 1, updated: 2 },
      locations: [location],
    },
  ],
}

function buttonMarkup(html: string, label: string): string {
  const labelIndex = html.indexOf(label)
  expect(labelIndex).toBeGreaterThanOrEqual(0)
  const start = html.lastIndexOf('<button', labelIndex)
  const end = html.indexOf('>', start)
  return html.slice(start, end + 1)
}

function buttonIsDisabled(html: string, label: string): boolean {
  return /\sdisabled(?:="")?(?=[\s>])/.test(buttonMarkup(html, label))
}

function renderDialog(harness: ClaraHarnessConnection) {
  spaceMocks.useHarnesses.mockReturnValue({ data: [harness], isLoading: false })
  spaceMocks.useAddProject.mockReturnValue({ mutate: vi.fn(), isPending: false })
  spaceMocks.useAvailableFolders.mockReturnValue([])
  return renderToStaticMarkup(<AddProjectDialog space={space} onClose={vi.fn()} />)
}

beforeEach(() => {
  spaceMocks.useHarnesses.mockReset()
  spaceMocks.useAddProject.mockReset()
  spaceMocks.useAvailableFolders.mockReset()
})

describe('AddProjectDialog folder browser integration', () => {
  it('enables Browse for an online harness with directory listing', () => {
    const html = renderDialog(makeHarness())

    expect(html).toContain('work-laptop')
    expect(html).toContain('Folder')
    expect(html).toContain('id="project-directory"')
    expect(html).toContain('Add project')
    expect(html).toContain('Browse')
    expect(buttonIsDisabled(html, 'Browse')).toBe(false)
    expect(html).not.toContain('project-directory-hint')
  })

  it('disables Browse and hints manual entry when the device is offline', () => {
    const html = renderDialog(makeHarness({ online: false }))

    expect(html).toContain('Browse')
    expect(buttonIsDisabled(html, 'Browse')).toBe(true)
    expect(html).toContain('project-directory-hint')
    expect(html).toContain('offline')
    expect(html).toContain('manually')
  })

  it('disables Browse when the adapter lacks directories.list', () => {
    const html = renderDialog(makeHarness({ capabilities: { directories: { list: false } } }))

    expect(buttonIsDisabled(html, 'Browse')).toBe(true)
    expect(html).toContain('update the adapter')
  })
})

describe('MergeProjectsDialog', () => {
  it('says what merging does, when not to, and that it is final', () => {
    const html = renderToStaticMarkup(
      <MergeProjectsDialog
        name="clara"
        pending={false}
        onMerge={vi.fn()}
        onKeepSeparate={vi.fn()}
        onClose={vi.fn()}
      />
    )
    for (const text of [
      'Merge with clara?',
      'combines their threads and Cases',
      'live deployment',
      'can’t be undone',
      'Keep separate',
    ]) {
      expect(html).toContain(text)
    }
  })
})
