import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  SHARED_ADAPTER_PATHS,
  adapterBaseline,
  assessSharedChanges,
  sharedAssessmentLines,
  sharedChangesSince,
  sharedDecision,
} from '../src/lib/release-shared.mjs'

const ALL_KINDS = ['opencode', 'claude', 'pi']
const CHANGED = {
  changed: true,
  files: ['packages/adapters/runtime/src/index.ts'],
  baselines: { claude: 'adapters-v0.1.0' },
}
const UNCHANGED = { changed: false, files: [], baselines: {} }

test('lists the transitive shared adapter packages', () => {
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
    assert.ok(SHARED_ADAPTER_PATHS.includes(path), path)
  }
})

test('falls back to the legacy adapters tag when a kind has no tag', () => {
  withRepo((dir) => {
    assert.equal(adapterBaseline(dir, 'claude'), 'adapters-v0.1.0')
  })
})

test('prefers the newest per-kind adapter tag', () => {
  withRepo((dir) => {
    git(dir, 'tag', 'adapter-claude-v0.1.5', 'adapters-v0.1.0')
    assert.equal(adapterBaseline(dir, 'claude'), 'adapter-claude-v0.1.5')
  })
})

test('reports shared source changes and ignores tests and docs', () => {
  withRepo((dir) => {
    const files = sharedChangesSince(dir, 'adapters-v0.1.0')
    assert.ok(files.includes('packages/adapters/runtime/src/index.ts'))
    assert.ok(!files.includes('packages/adapters/runtime/test/transport.test.ts'))
    assert.ok(!files.some((file) => /(^|\/)(test|tests|__tests__|fixtures)\//.test(file)))
    assert.ok(!files.some((file) => /\.(?:test|spec)\.[^/]+$/.test(file)))
    assert.ok(!files.some((file) => /\.md$/i.test(file)))
  })
})

test('assesses the union of shared changes for selected kinds', () => {
  withRepo((dir) => {
    const assessment = assessSharedChanges(dir, ['claude'])
    assert.equal(assessment.changed, true)
    assert.deepEqual(assessment.baselines, { claude: 'adapters-v0.1.0' })
    assert.ok(assessment.files.includes('packages/adapters/runtime/src/index.ts'))
    assert.deepEqual(assessSharedChanges(dir, []), { changed: false, files: [], baselines: {} })
  })
})

test('skips the decision when every kind is selected or nothing changed', () => {
  assert.deepEqual(sharedDecision(CHANGED, ALL_KINDS, {}, ALL_KINDS), { action: 'continue' })
  assert.deepEqual(sharedDecision(UNCHANGED, ['claude'], {}, ALL_KINDS), { action: 'continue' })
})

test('expands the selection with --yes or --shared=all', () => {
  assert.deepEqual(sharedDecision(CHANGED, ['claude'], { yes: true }, ALL_KINDS), {
    action: 'expand',
  })
  assert.deepEqual(sharedDecision(CHANGED, ['claude'], { shared: 'all' }, ALL_KINDS), {
    action: 'expand',
  })
})

test('keeps a subset with --shared=selected', () => {
  const decision = sharedDecision(CHANGED, ['claude'], { shared: 'selected' }, ALL_KINDS)
  assert.equal(decision.action, 'selected')
  assert.match(decision.warning, /claude/)
})

test('asks when shared code changed without a choice', () => {
  assert.equal(sharedDecision(CHANGED, ['claude'], {}, ALL_KINDS).action, 'ask')
})

test('caps the printed shared file list while keeping the full assessment', () => {
  const files = Array.from(
    { length: 12 },
    (_, index) => `packages/adapters/runtime/src/file-${index}.ts`
  )
  const lines = sharedAssessmentLines({ changed: true, files, baselines: {} })
  assert.equal(lines.filter((line) => line.startsWith('  packages/')).length, 10)
  assert.ok(lines.includes('  ... and 2 more'))
  assert.equal(files.length, 12)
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
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}
