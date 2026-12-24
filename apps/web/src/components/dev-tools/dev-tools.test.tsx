import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DevInfoDetails, type DevInfo } from '@/components/dev-tools/dev-tools'

const WORKTREE: DevInfo = {
  root: '/work/clara-worktrees/relay-hardening',
  name: 'relay-hardening',
  primary: false,
  branch: 'task/relay-hardening',
  commit: 'abcd1234',
  changedFiles: 0,
  startedAt: '2026-12-24T10:00:00.000Z',
}

const render = (info: Partial<DevInfo> = {}) =>
  renderToStaticMarkup(<DevInfoDetails info={{ ...WORKTREE, ...info }} />)

describe('DevInfoDetails', () => {
  it('identifies a worktree by path, branch, and commit', () => {
    const html = render()
    expect(html).toContain('/work/clara-worktrees/relay-hardening')
    expect(html).toContain('task/relay-hardening')
    expect(html).toContain('abcd1234')
    expect(html).toContain('>Worktree<')
    expect(html).toContain('>0<')
  })

  it('names the primary checkout', () => {
    expect(render({ primary: true, branch: 'main' })).toContain('Primary checkout')
  })

  it('separates a detached HEAD from a folder without git', () => {
    expect(render({ branch: null })).toContain('Detached HEAD')
    const html = render({ branch: null, commit: null, changedFiles: null })
    expect(html).not.toContain('Detached HEAD')
    expect(html).toContain('Unknown')
  })
})
