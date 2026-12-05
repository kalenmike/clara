import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import test from 'node:test'
import {
  SHARED_ADAPTER_PATHS,
  adapterBaseline,
  assessSharedChanges,
  sharedChangesSince,
} from '../src/lib/release-shared.mjs'
import { root } from '../src/lib/router.mjs'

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
  assert.equal(adapterBaseline(root, 'claude'), 'adapters-v0.1.0')
})

test('reports shared changes since the adapter baseline', () => {
  const baseline = adapterBaseline(root, 'claude')
  assert.ok(baseline)
  const files = sharedChangesSince(root, baseline)
  assert.ok(
    files.some((file) => file.startsWith('packages/adapters/runtime/')),
    files.join('\n')
  )

  const assessment = assessSharedChanges(root, ['claude'])
  assert.equal(assessment.changed, true)
  assert.ok(assessment.files.includes('packages/adapters/runtime/src/index.ts'))
  assert.deepEqual(assessment.baselines, { claude: 'adapters-v0.1.0' })
})

test('ignores test-only changes under the shared paths', () => {
  const files = sharedChangesSince(root, adapterBaseline(root, 'claude'))
  assert.ok(files.length > 0)
  assert.ok(!files.includes('packages/adapters/runtime/test/transport.test.ts'))
  assert.ok(!files.some((file) => /(^|\/)(test|tests|__tests__|fixtures)\//.test(file)))
  assert.ok(!files.some((file) => /\.(?:test|spec)\.[^/]+$/.test(file)))
  assert.ok(!files.some((file) => /\.md$/i.test(file)))
})

test('keeps shared source changes', () => {
  const files = sharedChangesSince(root, adapterBaseline(root, 'claude'))
  assert.ok(files.includes('packages/adapters/runtime/src/index.ts'))
})

test('caps the printed changed files while keeping the full assessment', () => {
  const assessment = assessSharedChanges(root, ['claude'])
  assert.ok(assessment.files.length > 10)

  const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')
  const result = spawnSync(
    process.execPath,
    [entry, 'release', 'adapters', 'patch', '--kinds', 'claude', '--dry-run'],
    { encoding: 'utf8' }
  )
  assert.notEqual(result.status, 0)

  const printed = [...result.stdout.matchAll(/^ {2}(packages\/\S+)$/gm)].map((match) => match[1])
  assert.equal(printed.length, 10)
  assert.match(result.stdout, new RegExp(`\\.\\.\\. and ${assessment.files.length - 10} more`))
  assert.ok(assessment.files.some((file) => !printed.includes(file)))
})

test('skips selected kinds without any adapter baseline', () => {
  const assessment = assessSharedChanges(root, [])
  assert.deepEqual(assessment, { changed: false, files: [], baselines: {} })
})
