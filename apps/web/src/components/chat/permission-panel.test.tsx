import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPermissionRequest } from '@clara/api-contract'
import { PermissionActions } from '@/components/chat/permission-card'
import { PermissionPanel } from '@/components/chat/permission-panel'

const state = vi.hoisted(() => ({ requests: [] as unknown[] }))
vi.mock('@/features/chat/use-permissions', () => ({
  usePendingPermissions: () => ({ data: state.requests }),
  useReplyPermission: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

function request(extra: Partial<ClaraPermissionRequest> = {}): ClaraPermissionRequest {
  return { id: 'p1', threadID: 't1', action: 'Bash', resources: ['touch a'], ...extra }
}

function renderPanel(requests: ClaraPermissionRequest[]) {
  state.requests = requests
  return renderToStaticMarkup(
    <PermissionPanel
      threadID="t1"
      directory="/repo"
      messages={[]}
      verbosity={{ activity: false } as never}
    />
  )
}

function render(extra: Partial<ClaraPermissionRequest>) {
  return renderPanel([request(extra)])
}

describe('PermissionPanel', () => {
  beforeEach(() => {
    state.requests = []
  })

  it('offers always for harnesses that do not report its scope', () => {
    const html = render({})
    expect(html).toContain('Always allow')
    expect(html).not.toContain('Always allow covers')
  })

  it('says what always covers', () => {
    expect(render({ save: ['Bash(touch a)'] })).toContain('Always allow covers: Bash(touch a)')
  })

  it('hides always when the request cannot be remembered', () => {
    const html = render({ alwaysAvailable: false })
    expect(html).not.toContain('Always allow')
    expect(html).toContain('This request can only be approved one at a time.')
    expect(html).toContain('Allow once')
  })

  it('shows one permission at a time with only the next arrow first', () => {
    const html = renderPanel([
      request({ id: 'p1', message: 'first request' }),
      request({ id: 'p2', action: 'Edit', message: 'second request', resources: ['touch b'] }),
    ])

    expect(html).toContain('first request')
    expect(html).not.toContain('second request')
    expect(html).toContain('1 of 2')
    expect(html).toContain('Next permission')
    expect(html).not.toContain('Previous permission')
  })

  it('omits the arrows for a single request', () => {
    const html = render({})
    expect(html).not.toContain('Next permission')
    expect(html).not.toContain('Previous permission')
    expect(html).not.toContain('1 of 1')
  })
})

describe('PermissionActions', () => {
  it('keeps every action disabled with a spinner on the chosen one while pending', () => {
    const html = renderToStaticMarkup(
      <PermissionActions request={request()} pendingDecision="once" onReply={vi.fn()} />
    )

    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('animate-spin')
    expect((html.match(/disabled=""/g) ?? []).length).toBe(3)
  })

  it('leaves the actions ready when no reply is pending', () => {
    const html = renderToStaticMarkup(<PermissionActions request={request()} onReply={vi.fn()} />)

    expect(html).not.toContain('aria-busy')
    expect(html).not.toContain('animate-spin')
    expect(html).not.toContain('disabled=""')
  })
})
