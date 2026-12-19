import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { SpaceIconDialog, SpaceIconEditor } from '@/components/spaces/space-icon-editor'

const spaceMocks = vi.hoisted(() => ({
  update: vi.fn(),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useUpdateSpace: () => spaceMocks.update,
}))

vi.mock('@clara/ui/components/dialog', () => ({
  Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
    open === false ? null : <>{children}</>,
  DialogClose: ({ children }: { children?: ReactNode }) => <>{children}</>,
  DialogContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
}))

function makeSpace(overrides: Partial<ClaraSpace> = {}): ClaraSpace {
  return {
    id: 'space-1',
    name: 'Clara',
    time: { created: 1, updated: 2, active: 3 },
    projects: [],
    ...overrides,
  }
}

function buttonMarkup(html: string, label: string): string {
  const labelIndex = html.indexOf(label)
  expect(labelIndex).toBeGreaterThanOrEqual(0)
  const start = html.lastIndexOf('<button', labelIndex)
  const end = html.indexOf('>', start)
  return html.slice(start, end + 1)
}

function renderDialog(space = makeSpace(), open = true) {
  return renderToStaticMarkup(<SpaceIconDialog space={space} open={open} onOpenChange={vi.fn()} />)
}

beforeEach(() => {
  spaceMocks.update.mockReset()
  spaceMocks.update.mockReturnValue({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
  })
})

describe('SpaceIconEditor', () => {
  it('puts an accessible edit button on the Space icon', () => {
    const html = renderToStaticMarkup(<SpaceIconEditor space={makeSpace()} />)

    expect(buttonMarkup(html, 'Edit Space icon')).toContain('aria-label="Edit Space icon"')
  })
})

describe('SpaceIconDialog', () => {
  it('offers image upload and color choices when there is no custom image', () => {
    const html = renderDialog(makeSpace({ icon: { color: 'mint' } }))

    expect(html).toContain('Edit Space icon')
    expect(html).toContain('Saved in Clara and shared with every client connected to this hub.')
    expect(html).toContain('Choose image')
    expect(html).not.toContain('Remove image')
    expect(html).toContain('Avatar color')
    expect(html).toContain('Use pink for the Space avatar')
    expect(html).toContain('Use mint for the Space avatar')
    expect(buttonMarkup(html, 'Use mint for the Space avatar')).toContain('aria-pressed="true"')
    expect(buttonMarkup(html, 'Use pink for the Space avatar')).toContain('aria-pressed="false"')
    expect(buttonMarkup(html, '>Default</button>')).toContain('aria-pressed="false"')
  })

  it('marks the default color when no avatar color is saved', () => {
    const html = renderDialog()

    expect(buttonMarkup(html, '>Default</button>')).toContain('aria-pressed="true"')
  })

  it('shows image replacement and removal while a custom image is set', () => {
    const html = renderDialog(
      makeSpace({ icon: { override: 'data:image/png;base64,image', color: 'mint' } })
    )

    expect(html).toContain('src="data:image/png;base64,image"')
    expect(html).toContain('Replace image')
    expect(html).toContain('Remove image')
    expect(html).toContain('A custom image overrides the avatar color and discovered favicon.')
    expect(html).not.toContain('Avatar color')
    expect(html).not.toContain('Use mint for the Space avatar')
  })

  it('stays closed when open is false', () => {
    const html = renderDialog(makeSpace(), false)

    expect(html).not.toContain('Edit Space icon')
    expect(html).not.toContain('Saved in Clara')
  })
})
