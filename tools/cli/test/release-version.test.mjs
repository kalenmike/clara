import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bumpVersion,
  compareVersions,
  isBumpLevel,
  normalizeVersion,
  releaseTag,
} from '../src/lib/release-version.mjs'

test('normalizes a leading v and surrounding whitespace', () => {
  assert.equal(normalizeVersion('  v1.2.3  '), '1.2.3')
  assert.equal(normalizeVersion('1.2.3-rc.1+build.5'), '1.2.3-rc.1+build.5')
  assert.equal(normalizeVersion('v0.0.1'), '0.0.1')
})

test('rejects invalid versions', () => {
  for (const value of ['1.2', '1.2.3.4', '01.2.3', '1.02.3', 'not-a-version', '', 'vv1.2.3']) {
    assert.throws(() => normalizeVersion(value), /Invalid version/, value)
  }
  assert.throws(() => normalizeVersion(null), /must be a string/)
  assert.throws(() => normalizeVersion(123), /must be a string/)
})

test('recognizes the three bump levels', () => {
  assert.equal(isBumpLevel('major'), true)
  assert.equal(isBumpLevel('minor'), true)
  assert.equal(isBumpLevel('patch'), true)
  assert.equal(isBumpLevel('prerelease'), false)
  assert.equal(isBumpLevel('PATCH'), false)
  assert.equal(isBumpLevel(undefined), false)
})

test('bumps stable versions and resets lower components', () => {
  const cases = [
    ['1.2.3', 'major', '2.0.0'],
    ['1.2.3', 'minor', '1.3.0'],
    ['1.2.3', 'patch', '1.2.4'],
    ['v0.9.9', 'major', '1.0.0'],
    ['0.1.0', 'minor', '0.2.0'],
    ['1.2.3+build.5', 'patch', '1.2.4'],
  ]

  for (const [current, level, expected] of cases) {
    assert.equal(bumpVersion(current, level), expected, `${current} ${level}`)
  }
})

test('refuses to bump a prerelease automatically', () => {
  assert.throws(
    () => bumpVersion('1.2.3-rc.1', 'patch'),
    /Cannot bump prerelease version "1\.2\.3-rc\.1".*pass an exact --version/
  )
  assert.throws(() => bumpVersion('v1.2.3-rc.1+build.5', 'major'), /pass an exact --version/)
})

test('rejects an unknown bump level', () => {
  assert.throws(() => bumpVersion('1.2.3', 'prerelease'), /Unknown bump level/)
})

test('compares stable versions by their numeric core', () => {
  const cases = [
    ['1.2.3', '1.2.3', 0],
    ['1.2.3', '1.2.4', -1],
    ['1.2.4', '1.2.3', 1],
    ['1.3.0', '1.2.9', 1],
    ['v2.0.0', '1.9.9', 1],
    ['10.0.0', '9.9.9', 1],
  ]

  for (const [left, right, expected] of cases) {
    assert.equal(compareVersions(left, right), expected, `${left} vs ${right}`)
  }
})

test('orders prereleases before the matching stable release', () => {
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0'), -1)
  assert.equal(compareVersions('1.0.0', '1.0.0-alpha'), 1)
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1)
  assert.equal(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.beta'), -1)
  assert.equal(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.10'), -1)
  assert.equal(compareVersions('1.0.0-beta', '1.0.0-alpha'), 1)
})

test('ignores build metadata when comparing', () => {
  assert.equal(compareVersions('1.0.0+build.1', '1.0.0+build.2'), 0)
  assert.equal(compareVersions('1.0.0-rc.1+build.1', '1.0.0-rc.1+build.2'), 0)
})

test('rejects invalid versions when comparing', () => {
  assert.throws(() => compareVersions('1.2', '1.2.3'), /Invalid version/)
  assert.throws(() => compareVersions('1.2.3', 'nope'), /Invalid version/)
})

test('builds channel tags from a prefix and version', () => {
  assert.equal(releaseTag('v', '1.2.3'), 'v1.2.3')
  assert.equal(releaseTag('desktop-v', '0.2.0'), 'desktop-v0.2.0')
  assert.equal(releaseTag('adapter-opencode-v', '1.0.0'), 'adapter-opencode-v1.0.0')
})
