import type { ComponentProps, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FolderPickerDialog, FolderPickerPanel } from '@/components/spaces/folder-picker-dialog'

const directoryMocks = vi.hoisted(() => ({
  useDirectoryList: vi.fn(),
  useCreateDirectory: vi.fn(),
}))

vi.mock('@/features/spaces/use-directories', () => ({
  useDirectoryList: directoryMocks.useDirectoryList,
  useCreateDirectory: directoryMocks.useCreateDirectory,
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

function listQuery(overrides: Record<string, unknown> = {}) {
  return {
    data: undefined,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  }
}

const listing = {
  path: '/home/user',
  parent: '/home',
  home: '/home/user',
  data: [
    { name: 'projects', path: '/home/user/projects' },
    { name: '.config', path: '/home/user/.config' },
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

function renderPicker(overrides: Partial<ComponentProps<typeof FolderPickerDialog>> = {}) {
  return renderToStaticMarkup(
    <FolderPickerDialog
      harnessID="harness-1"
      harnessLabel="Laptop"
      open
      onOpenChange={vi.fn()}
      canCreate={false}
      onSelect={vi.fn()}
      {...overrides}
    />
  )
}

beforeEach(() => {
  directoryMocks.useDirectoryList.mockReset()
  directoryMocks.useCreateDirectory.mockReset()
  directoryMocks.useCreateDirectory.mockReturnValue({ mutate: vi.fn(), isPending: false })
})

describe('FolderPickerDialog', () => {
  it('renders the loaded folders with canonical editable path, hidden toggle, and use action', () => {
    directoryMocks.useDirectoryList.mockReturnValue(listQuery({ data: listing }))

    const html = renderPicker()

    expect(html).toContain('Choose folder')
    expect(html).toContain('Browse folders on Laptop.')
    expect(html).toContain('value="/home/user"')
    expect(html).toContain('aria-label="Current folder"')
    expect(html).toContain('aria-label="Go to folder"')
    expect(html).toContain('aria-label="Show hidden folders"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('projects')
    expect(html).not.toContain('.config')
    expect(html).toContain(' Up</button>')
    expect(html).toContain(' Home</button>')
    expect(html).toContain('Use this folder')
    expect(html).toContain('Cancel')
    expect(buttonIsDisabled(html, 'Use this folder')).toBe(false)
    expect(html).not.toContain('New folder')
    expect(html).not.toContain('Create folder')
    expect(directoryMocks.useDirectoryList).toHaveBeenCalledWith('harness-1', undefined, true)
  })

  it('shows hidden-only folders with a way to reveal them', () => {
    directoryMocks.useDirectoryList.mockReturnValue(
      listQuery({
        data: {
          path: '/home/user',
          home: '/home/user',
          data: [{ name: '.config', path: '/home/user/.config' }],
        },
      })
    )

    const html = renderPicker()

    expect(html).toContain('Only hidden folders in this directory.')
    expect(html).not.toContain('/home/user/.config')
    expect(html).toContain('Show hidden folders')
    expect(buttonIsDisabled(html, 'Use this folder')).toBe(false)
  })

  it('labels the panel action as Back when a host dialog swaps it in place', () => {
    directoryMocks.useDirectoryList.mockReturnValue(listQuery({ data: listing }))

    const html = renderToStaticMarkup(
      <FolderPickerPanel
        harnessID="harness-1"
        harnessLabel="Laptop"
        canCreate={false}
        onSelect={vi.fn()}
        onBack={vi.fn()}
      />
    )

    expect(html).toContain('Choose folder')
    expect(html).toContain('Back</button>')
    expect(html).not.toContain('Cancel')
    expect(buttonIsDisabled(html, 'Use this folder')).toBe(false)
  })

  it('starts at a trimmed initial path and exposes new folder only when allowed', () => {
    directoryMocks.useDirectoryList.mockReturnValue(
      listQuery({ data: { path: '/work', home: '/home/user', data: [] } })
    )

    const html = renderPicker({ initialPath: '  /work  ', canCreate: true })

    expect(html).toContain('/work')
    expect(html).toContain('New folder')
    expect(html).toContain('placeholder="work/app"')
    expect(html).toContain('Create folder')
    expect(buttonIsDisabled(html, 'Create folder')).toBe(true)
    expect(html).not.toContain(' Up</button>')
    expect(directoryMocks.useDirectoryList).toHaveBeenCalledWith('harness-1', '/work', true)
  })

  it('shows loading, empty, truncated, and error states', () => {
    directoryMocks.useDirectoryList.mockReturnValue(listQuery({ isPending: true }))
    const loading = renderPicker()
    expect(loading).toContain('Loading folders…')
    expect(buttonIsDisabled(loading, 'Use this folder')).toBe(true)

    directoryMocks.useDirectoryList.mockReturnValue(
      listQuery({ data: { path: '/empty', home: '/home/user', data: [] } })
    )
    const empty = renderPicker({ initialPath: '/empty' })
    expect(empty).toContain('No folders in this directory.')
    expect(buttonIsDisabled(empty, 'Use this folder')).toBe(false)

    directoryMocks.useDirectoryList.mockReturnValue(
      listQuery({ data: { ...listing, truncated: true } })
    )
    const truncated = renderPicker()
    expect(truncated).toContain('Only the first 2 folders are shown.')

    directoryMocks.useDirectoryList.mockReturnValue(
      listQuery({ isError: true, error: new Error('Harness offline') })
    )
    const error = renderPicker()
    expect(error).toContain('Could not list this folder.')
    expect(error).toContain('Harness offline')
    expect(error).toContain('Retry')
    expect(buttonIsDisabled(error, 'Use this folder')).toBe(true)
    expect(buttonIsDisabled(error, 'Home')).toBe(true)
  })

  it('marks the new folder form busy while creating', () => {
    directoryMocks.useDirectoryList.mockReturnValue(listQuery({ data: listing }))
    directoryMocks.useCreateDirectory.mockReturnValue({ mutate: vi.fn(), isPending: true })

    const html = renderPicker({ canCreate: true })

    expect(buttonIsDisabled(html, 'Create folder')).toBe(true)
    expect(html).toContain('animate-spin')
    expect(html).toContain('disabled=""')
  })
})
