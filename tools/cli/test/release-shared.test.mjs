import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  SHARED_ADAPTER_PATHS,
  adapterBaseline,
  assessSharedChanges,
  sharedAssessmentLines,
  sharedChangesSince,
  sharedDecision,
} from '../src/lib/release-shared.mjs'

const ALL_KINDS = ['opencode', 'claude', 'pi', 'antigravity', 'codex']
const CHANGED = {
  changed: true,
  files: ['packages/adapters/runtime/src/index.ts'],
  baselines: { claude: 'adapters-v0.1.0' },
}
const UNCHANGED = { changed: false, files: [], baselines: {} }

it('lists the transitive shared adapter packages', () => {
  for (const path of [
    'packages/adapters/artifact',
    'packages/adapters/state',
    'packages/adapters/runner',
    'packages/adapters/runtime',
    'packages/contracts/api-contract',
    'packages/contracts/harness-protocol',
    'packages/contracts/shared-types',
    'packages/crypto',
    'packages/registry',
    'packages/release',
  ]) {
    expect(SHARED_ADAPTER_PATHS.includes(path), path).toBeTruthy()
  }
})

it('falls back to the legacy adapters tag when a kind has no tag', () => {
  withRepo((dir) => {
    expect(adapterBaseline(dir, 'claude')).toBe('adapters-v0.1.0')
  })
})

it('prefers the newest per-kind adapter tag', () => {
  withRepo((dir) => {
    git(dir, 'tag', 'adapter-claude-v0.1.5', 'adapters-v0.1.0')
    expect(adapterBaseline(dir, 'claude')).toBe('adapter-claude-v0.1.5')
  })
})

it('reports shared source changes and ignores tests and docs', () => {
  withRepo((dir) => {
    const files = sharedChangesSince(dir, 'adapters-v0.1.0')
    expect(files.includes('packages/adapters/runtime/src/index.ts')).toBeTruthy()
    expect(!files.includes('packages/adapters/runtime/test/transport.test.ts')).toBeTruthy()
    expect(!files.some((file) => /(^|\/)(test|tests|__tests__|fixtures)\//.test(file))).toBeTruthy()
    expect(!files.some((file) => /\.(?:test|spec)\.[^/]+$/.test(file))).toBeTruthy()
    expect(!files.some((file) => /\.md$/i.test(file))).toBeTruthy()
  })
})

it('assesses the union of shared changes for selected kinds', () => {
  withRepo((dir) => {
    const assessment = assessSharedChanges(dir, ['claude'])
    expect(assessment.changed).toBe(true)
    expect(assessment.baselines).toEqual({ claude: 'adapters-v0.1.0' })
    expect(assessment.files.includes('packages/adapters/runtime/src/index.ts')).toBeTruthy()
    expect(assessSharedChanges(dir, [])).toEqual({ changed: false, files: [], baselines: {} })
  })
})

it('skips the decision when every kind is selected or nothing changed', () => {
  expect(sharedDecision(CHANGED, ALL_KINDS, {}, ALL_KINDS)).toEqual({ action: 'continue' })
  expect(sharedDecision(UNCHANGED, ['claude'], {}, ALL_KINDS)).toEqual({ action: 'continue' })
})

it('expands the selection with --yes or --shared=all', () => {
  expect(sharedDecision(CHANGED, ['claude'], { yes: true }, ALL_KINDS)).toEqual({
    action: 'expand',
  })
  expect(sharedDecision(CHANGED, ['claude'], { shared: 'all' }, ALL_KINDS)).toEqual({
    action: 'expand',
  })
})

it('keeps a subset with --shared=selected', () => {
  const decision = sharedDecision(CHANGED, ['claude'], { shared: 'selected' }, ALL_KINDS)
  expect(decision.action).toBe('selected')
  expect(decision.warning).toMatch(/claude/)
})

it('asks when shared code changed without a choice', () => {
  expect(sharedDecision(CHANGED, ['claude'], {}, ALL_KINDS).action).toBe('ask')
})

it('caps the printed shared file list while keeping the full assessment', () => {
  const files = Array.from(
    { length: 12 },
    (_, index) => `packages/adapters/runtime/src/file-${index}.ts`
  )
  const lines = sharedAssessmentLines({ changed: true, files, baselines: {} })
  expect(lines.filter((line) => line.startsWith('  packages/')).length).toBe(10)
  expect(lines.includes('  ... and 2 more')).toBeTruthy()
  expect(files.length).toBe(12)
})

function withRepo(run) {
  const dir = createRepo()
  try {
    return run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function createRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'clara-shared-'))
  git(dir, 'init')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  mkdirSync(join(dir, 'packages/adapters/runtime/src'), { recursive: true })
  mkdirSync(join(dir, 'packages/adapters/runtime/test'), { recursive: true })
  writeFileSync(join(dir, 'packages/adapters/runtime/src/index.ts'), 'export const value = 1\n')
  writeFileSync(join(dir, 'packages/adapters/runtime/test/transport.test.ts'), 'old\n')
  writeFileSync(join(dir, 'packages/adapters/runtime/README.md'), 'old\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-m', 'initial')
  git(dir, 'tag', 'adapters-v0.1.0')
  writeFileSync(join(dir, 'packages/adapters/runtime/src/index.ts'), 'export const value = 2\n')
  writeFileSync(join(dir, 'packages/adapters/runtime/test/transport.test.ts'), 'new\n')
  writeFileSync(join(dir, 'packages/adapters/runtime/README.md'), 'new\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-m', 'shared change')
  return dir
}

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  return result.stdout.trim()
}
