import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraProject } from '@clara/api-contract'
import { ForwardProjectDialog } from '@/components/chat/forward-project-dialog'

vi.mock('@clara/ui/components/dialog', () => ({
  Dialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
    open === false ? null : <>{children}</>,
  DialogContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>,
}))

function project(id: string, name: string, canonical: string): ClaraProject {
  return {
    id,
    spaceID: 'space-1',
    name,
    canonical,
    time: { created: 0, updated: 0 },
    locations: [
      {
        id: `location-${id}`,
        projectID: id,
        harnessID: 'harness',
        harnessKind: 'test',
        harnessLabel: 'Harness',
        online: true,
        directory: canonical,
        canonical,
        harnessProjectIDs: [`harness-${id}`],
        linked: true,
      },
    ],
  }
}

function render(input: { open?: boolean; pending?: boolean; initialProjectID?: string }): string {
  const projects = [project('a', 'Alpha', '/work/alpha'), project('b', 'Beta', '/work/beta')]
  return renderToStaticMarkup(
    <ForwardProjectDialog
      open={input.open ?? true}
      projects={projects}
      initialProjectID={input.initialProjectID ?? 'b'}
      pending={input.pending ?? false}
      onOpenChange={vi.fn()}
      onConfirm={vi.fn()}
    />
  )
}

function buttonMarkup(html: string, label: string): string {
  const buttons = html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? []
  const match = buttons.find((button) => button.includes(label))
  expect(match).toBeDefined()
  const markup = match ?? ''
  return markup.slice(0, markup.indexOf('>') + 1)
}

describe('ForwardProjectDialog', () => {
  it('lists the candidate Projects and preselects the initial choice', () => {
    const html = render({ initialProjectID: 'b' })

    expect(html).toContain('Forward to a Project')
    expect(html).toContain('Alpha')
    expect(html).toContain('/work/alpha')
    expect(html).toContain('Beta')
    expect(html).toContain('/work/beta')
    expect(buttonMarkup(html, 'Beta')).toContain('aria-checked="true"')
    expect(buttonMarkup(html, 'Alpha')).toContain('aria-checked="false"')
  })

  it('falls back to the first Project when the initial choice is missing', () => {
    const html = render({ initialProjectID: 'missing' })

    expect(buttonMarkup(html, 'Alpha')).toContain('aria-checked="true"')
    expect(buttonMarkup(html, 'Beta')).toContain('aria-checked="false"')
  })

  it('disables cancel and forward while the forward is pending', () => {
    const html = render({ pending: true })

    expect(buttonMarkup(html, 'Cancel')).toContain('disabled')
    expect(buttonMarkup(html, 'Forward')).toContain('disabled')
  })

  it('stays closed when open is false', () => {
    expect(render({ open: false })).toBe('')
  })
})
