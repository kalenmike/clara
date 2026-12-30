import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraPermissionRequest } from '@clara/api-contract'
import { PermissionPanel } from '@/components/chat/permission-panel'

const state = vi.hoisted(() => ({ requests: [] as unknown[] }))
vi.mock('@/features/chat/use-permissions', () => ({
  usePendingPermissions: () => ({ data: state.requests }),
  useReplyPermission: () => ({ mutate: vi.fn(), isPending: false }),
}))

function render(extra: Partial<ClaraPermissionRequest>) {
  state.requests = [{ id: 'p1', threadID: 't1', action: 'Bash', resources: ['touch a'], ...extra }]
  return renderToStaticMarkup(
    <PermissionPanel
      threadID="t1"
      directory="/repo"
      messages={[]}
      verbosity={{ activity: false } as never}
    />
  )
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
})
