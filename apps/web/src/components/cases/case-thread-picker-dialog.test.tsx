import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ClaraCaseThread, ClaraSpace } from '@clara/api-contract'
import { CaseThreadPickerDialog } from '@/components/cases/case-thread-picker-dialog'

const threads = vi.hoisted(() => [
  {
    id: 'thread-1',
    harnessID: 'harness-1',
    spaceID: 'space-1',
    projectID: 'project-1',
    title: 'Existing thread',
    agent: 'build',
    harnessProjectID: 'harness-project-1',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/work/alpha' },
  },
  {
    id: 'thread-2',
    harnessID: 'harness-2',
    spaceID: 'space-1',
    projectID: 'project-2',
    title: 'Second thread',
    agent: 'plan',
    harnessProjectID: 'harness-project-2',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
    location: { directory: '/work/beta' },
  },
])

vi.mock('@/features/threads/use-threads', () => ({
  useThreads: () => ({ data: { data: threads }, isLoading: false, isError: false }),
}))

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

vi.mock('@clara/ui/components/scroll-area', () => ({
  ScrollArea: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))

vi.mock('@clara/ui/components/checkbox', () => ({
  Checkbox: ({
    checked = false,
    disabled = false,
  }: {
    checked?: boolean | 'indeterminate'
    disabled?: boolean
  }) => <input type="checkbox" checked={checked === true} disabled={disabled} readOnly />,
}))

function space(): ClaraSpace {
  return {
    id: 'space-1',
    name: 'Work',
    time: { created: 1, updated: 1, active: 1 },
    projects: [
      {
        id: 'project-1',
        spaceID: 'space-1',
        canonical: '/work/alpha',
        name: 'Alpha',
        time: { created: 1, updated: 1 },
        locations: [],
      },
      {
        id: 'project-2',
        spaceID: 'space-1',
        canonical: '/work/beta',
        name: 'Beta',
        time: { created: 1, updated: 1 },
        locations: [],
      },
    ],
  }
}

function existingThread(): ClaraCaseThread {
  return {
    harnessID: 'harness-1',
    threadID: 'thread-1',
    spaceID: 'space-1',
    title: 'Existing thread',
    explicit: true,
  }
}

describe('CaseThreadPickerDialog', () => {
  it('lists Space threads across projects and harnesses with automatic subthread preview', () => {
    const html = renderToStaticMarkup(
      <CaseThreadPickerDialog
        open
        onOpenChange={() => undefined}
        spaceID="space-1"
        space={space()}
        existingThreads={[existingThread()]}
        onAdd={() => undefined}
      />
    )

    expect(html).toContain('Add threads')
    expect(html).toContain('Subthreads of the threads you select are included automatically.')
    expect(html).toContain('Existing thread')
    expect(html).toContain('Second thread')
    expect(html).toContain('Alpha')
    expect(html).toContain('Beta')
    expect(html).toContain('Already linked')
    expect(html).toContain('Add 0 threads')
  })
})
