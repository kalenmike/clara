import type { ReactNode } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearArchiveCheck, requestArchiveCheck } from '@/features/threads/archive-check-store'
import { ArchiveCheckDialog } from './archive-check-dialog'

vi.mock('@/features/chat/use-chat', () => ({
  useSendPrompt: () => ({ mutate: vi.fn() }),
}))

// The real dialog renders through a portal, which static markup leaves out.
vi.mock('@clara/ui/components/dialog', () => {
  const pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) =>
      open ? <div role="dialog">{children}</div> : null,
    DialogContent: pass,
    DialogDescription: pass,
    DialogFooter: pass,
    DialogHeader: pass,
    DialogTitle: pass,
  }
})

const THREAD = { id: 'a', title: 'Fix login', time: { created: 1, updated: 1 } } as ClaraThread

beforeEach(() => {
  clearArchiveCheck()
})

describe('ArchiveCheckDialog', () => {
  it('renders nothing until an archive is held back', () => {
    expect(renderToStaticMarkup(<ArchiveCheckDialog />)).toBe('')
  })

  it('lists what is unfinished and offers the three choices', () => {
    requestArchiveCheck({
      thread: THREAD,
      findings: ['3 files not committed', '2 commits not in main'],
      proceed: vi.fn(),
    })

    const html = renderToStaticMarkup(<ArchiveCheckDialog />)

    expect(html).toContain('Fix login still has work that has not landed.')
    expect(html).toContain('3 files not committed')
    expect(html).toContain('2 commits not in main')
    expect(html).toContain('Cancel')
    expect(html).toContain('Ask the agent to finish')
    expect(html).toContain('Archive anyway')
  })

  it('does not offer to prompt a thread that can only be read', () => {
    requestArchiveCheck({
      thread: { ...THREAD, readOnly: true },
      findings: ['2 commits not in main'],
      proceed: vi.fn(),
    })

    expect(renderToStaticMarkup(<ArchiveCheckDialog />)).not.toContain('Ask the agent to finish')
  })
})
