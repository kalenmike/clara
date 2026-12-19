import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { SpaceStartupScript } from '@/components/spaces/space-startup-script'

const spaceMocks = vi.hoisted(() => ({
  update: vi.fn(),
}))

vi.mock('@/features/spaces/use-spaces', () => ({
  useUpdateSpace: () => spaceMocks.update,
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

beforeEach(() => {
  spaceMocks.update.mockReset()
  spaceMocks.update.mockReturnValue({ mutate: vi.fn() })
})

describe('SpaceStartupScript', () => {
  it('renders the startup script on its own without the old settings heading', () => {
    const html = renderToStaticMarkup(
      <SpaceStartupScript space={makeSpace({ startupScript: 'pnpm install' })} />
    )

    expect(html).toContain('Space startup script')
    expect(html).toContain('Runs after the harness creates a new worktree')
    expect(html).toContain('value="pnpm install"')
    expect(html).toContain('placeholder="e.g. pnpm install"')
    expect(html).toContain('Save')
    expect(html).not.toContain('Space settings')
    expect(html).not.toContain('Saved in Clara and shared')
  })
})
