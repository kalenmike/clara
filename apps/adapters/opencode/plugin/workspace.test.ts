import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  catalogPath,
  localWorkspacePath,
  needsExplicitWorkspace,
  ownsWorkspace,
  resolveWorkspace,
} from './workspace.ts'

it('prefers the container workspace override', () => {
  expect(
    resolveWorkspace(
      { worktree: '/session', directory: '/project' },
      { CLARA_ENGINE_WORKSPACE: '/mounted' },
      '/cwd'
    )
  ).toBe('/mounted')
})

it('reads the historical workspace variable', () => {
  expect(
    resolveWorkspace(
      { worktree: '/session', directory: '/project' },
      { CLARA_ORCHESTRATION_WORKSPACE: '/mounted' },
      '/cwd'
    )
  ).toBe('/mounted')
})

it('prefers the session worktree over its directory', () => {
  expect(resolveWorkspace({ worktree: '/worktree', directory: '/worktree/src' }, {}, '/cwd')).toBe(
    '/worktree'
  )
})

it('uses the tool directory when no worktree is provided', () => {
  expect(resolveWorkspace({ directory: '/project' }, {}, '/cwd')).toBe('/project')
})

it('maps a missing engine workspace to the adapter workspace', () => {
  const current = mkdtempSync(join(tmpdir(), 'clara-adapter-workspace-'))
  try {
    expect(localWorkspacePath('/engine/host/workspace', current)).toBe(current)
    expect(localWorkspacePath(current, current)).toBe(current)
  } finally {
    rmSync(current, { recursive: true, force: true })
  }
})

it('owns runs by origin workspace and tolerates a remote engine path', () => {
  const current = mkdtempSync(join(tmpdir(), 'clara-adapter-owns-'))
  const other = mkdtempSync(join(tmpdir(), 'clara-adapter-other-'))
  try {
    expect(ownsWorkspace({ origin_workspace: current }, current)).toBe(true)
    expect(ownsWorkspace({ origin_workspace: '/engine/host/workspace' }, current)).toBe(true)
    expect(ownsWorkspace({ workspace: '/engine/host/workspace' }, current)).toBe(true)
    expect(ownsWorkspace({ workspace: other }, current)).toBe(false)
  } finally {
    rmSync(current, { recursive: true, force: true })
    rmSync(other, { recursive: true, force: true })
  }
})

it('falls back to the legacy workspace fields', () => {
  expect(resolveWorkspace({ workspace: '/legacy' }, {}, '/cwd')).toBe('/legacy')
  expect(resolveWorkspace({ location: { directory: '/location' } }, {}, '/cwd')).toBe('/location')
})

it('falls back to the current directory and ignores blanks', () => {
  expect(resolveWorkspace(undefined, {}, '/cwd')).toBe('/cwd')
  expect(resolveWorkspace({ worktree: '  ' }, {}, '/cwd')).toBe('/cwd')
})

it('detects an orchestrator that needs an explicit workspace', () => {
  const legacy = Object.assign(new Error('workspace query is required'), {
    code: 'workspace_required',
  })
  expect(needsExplicitWorkspace(legacy)).toBe(true)
  expect(needsExplicitWorkspace(new Error('other'))).toBe(false)
  expect(needsExplicitWorkspace('workspace_required')).toBe(false)
})

it('addresses the configured catalog only for a legacy orchestrator', () => {
  expect(catalogPath()).toBe('/v1/catalog')
  expect(catalogPath('/workspace/clara')).toBe('/v1/catalog?workspace=%2Fworkspace%2Fclara')
})
