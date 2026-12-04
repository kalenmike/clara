import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { ComposerTabStrip } from '@/components/chat/composer-tab-strip'
import type { SessionStatusKind } from '@/features/sessions/session-status'

const state = vi.hoisted(() => ({
  forms: [] as Array<{ id: string }>,
  status: 'plan' as SessionStatusKind,
}))

vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/features/chat/use-composer-tab-status', () => ({
  useComposerTabStatus: () => state.status,
}))
vi.mock('@/features/sessions/use-sessions', () => ({
  useSession: () => ({
    data: { id: 'session-1', title: 'A session', agent: 'plan', time: {}, location: {} },
  }),
}))
vi.mock('@/features/chat/use-forms', () => ({
  useSessionForms: () => ({ data: state.forms }),
}))
vi.mock('@/features/sessions/use-wording', () => ({
  useSessionWording: () => ({ lowerSingular: 'session' }),
}))
vi.mock('@/features/chat/composer-header-slot', () => ({
  ChatToolsSlot: () => null,
  MessageNavSlot: () => null,
}))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => true }))

function render() {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ComposerTabStrip
        tabs={[{ sessionID: 'session-1', projectID: 'project-1' }]}
        mode="pinned"
        autoHide={false}
        pinned={false}
        currentSessionID={undefined}
        selectedSessionID="session-1"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onToggleExpand={vi.fn()}
        onToggleCollapse={vi.fn()}
        onTogglePin={vi.fn()}
      />
    </TooltipProvider>
  )
}

describe('ComposerTabStrip', () => {
  beforeEach(() => {
    state.forms = []
    state.status = 'plan'
  })

  it('shows a ready plan as a status mark without a count badge', () => {
    const html = render()

    expect(html).toContain('Ready for Review')
    expect(html).not.toContain('request waiting')
    expect(html).not.toContain('requests waiting')
  })

  it('still counts waiting question forms', () => {
    state.status = 'question'
    state.forms = [{ id: 'form-1' }, { id: 'form-2' }]

    const html = render()

    expect(html).toContain('2 requests waiting')
  })
})
