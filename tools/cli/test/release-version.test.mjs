import { expect, it } from 'vitest'
import {
  bumpVersion,
  compareVersions,
  isBumpLevel,
  normalizeVersion,
  releaseTag,
} from '../src/lib/release-version.mjs'

it('normalizes a leading v and surrounding whitespace', () => {
  expect(normalizeVersion('  v1.2.3  ')).toBe('1.2.3')
  expect(normalizeVersion('1.2.3-rc.1+build.5')).toBe('1.2.3-rc.1+build.5')
  expect(normalizeVersion('v0.0.1')).toBe('0.0.1')
})

it('rejects invalid versions', () => {
  for (const value of ['1.2', '1.2.3.4', '01.2.3', '1.02.3', 'not-a-version', '', 'vv1.2.3']) {
    expect(() => normalizeVersion(value), value).toThrow(/Invalid version/)
  }
  expect(() => normalizeVersion(null)).toThrow(/must be a string/)
  expect(() => normalizeVersion(123)).toThrow(/must be a string/)
})

it('recognizes the three bump levels', () => {
  expect(isBumpLevel('major')).toBe(true)
  expect(isBumpLevel('minor')).toBe(true)
  expect(isBumpLevel('patch')).toBe(true)
  expect(isBumpLevel('prerelease')).toBe(false)
  expect(isBumpLevel('PATCH')).toBe(false)
  expect(isBumpLevel(undefined)).toBe(false)
})

it('bumps stable versions and resets lower components', () => {
  const cases = [
    ['1.2.3', 'major', '2.0.0'],
    ['1.2.3', 'minor', '1.3.0'],
    ['1.2.3', 'patch', '1.2.4'],
    ['v0.9.9', 'major', '1.0.0'],
    ['0.1.0', 'minor', '0.2.0'],
    ['1.2.3+build.5', 'patch', '1.2.4'],
  ]

  for (const [current, level, expected] of cases) {
    expect(bumpVersion(current, level), `${current} ${level}`).toBe(expected)
  }
})

it('refuses to bump a prerelease automatically', () => {
  expect(() => bumpVersion('1.2.3-rc.1', 'patch')).toThrow(
    /Cannot bump prerelease version "1\.2\.3-rc\.1".*pass an exact --version/
  )
  expect(() => bumpVersion('v1.2.3-rc.1+build.5', 'major')).toThrow(/pass an exact --version/)
})

it('rejects an unknown bump level', () => {
  expect(() => bumpVersion('1.2.3', 'prerelease')).toThrow(/Unknown bump level/)
})

it('compares stable versions by their numeric core', () => {
  const cases = [
    ['1.2.3', '1.2.3', 0],
    ['1.2.3', '1.2.4', -1],
    ['1.2.4', '1.2.3', 1],
    ['1.3.0', '1.2.9', 1],
    ['v2.0.0', '1.9.9', 1],
    ['10.0.0', '9.9.9', 1],
  ]

  for (const [left, right, expected] of cases) {
    expect(compareVersions(left, right), `${left} vs ${right}`).toBe(expected)
  }
})

it('orders prereleases before the matching stable release', () => {
  expect(compareVersions('1.0.0-alpha', '1.0.0')).toBe(-1)
  expect(compareVersions('1.0.0', '1.0.0-alpha')).toBe(1)
  expect(compareVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1)
  expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.beta')).toBe(-1)
  expect(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.10')).toBe(-1)
  expect(compareVersions('1.0.0-beta', '1.0.0-alpha')).toBe(1)
})

it('ignores build metadata when comparing', () => {
  expect(compareVersions('1.0.0+build.1', '1.0.0+build.2')).toBe(0)
  expect(compareVersions('1.0.0-rc.1+build.1', '1.0.0-rc.1+build.2')).toBe(0)
})

it('rejects invalid versions when comparing', () => {
  expect(() => compareVersions('1.2', '1.2.3')).toThrow(/Invalid version/)
  expect(() => compareVersions('1.2.3', 'nope')).toThrow(/Invalid version/)
})

it('builds channel tags from a prefix and version', () => {
  expect(releaseTag('v', '1.2.3')).toBe('v1.2.3')
  expect(releaseTag('desktop-v', '0.2.0')).toBe('desktop-v0.2.0')
  expect(releaseTag('adapter-opencode-v', '1.0.0')).toBe('adapter-opencode-v1.0.0')
})
