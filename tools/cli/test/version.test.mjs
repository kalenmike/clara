import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { channelVersion, checkoutVersion, devVersion } from '../../build/version.mjs'
import { root } from '../src/lib/router.mjs'

function manifestVersion(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8')).version
}

it('devVersion tags a checkout build with its commit', () => {
  expect(devVersion('0.1.0', 'abc1234')).toBe('0.1.0-dev+abc1234')
  expect(devVersion('0.1.0', '')).toBe('0.1.0-dev+local')
})

it('checkoutVersion identifies the repository', () => {
  const version = manifestVersion('package.json')
  expect(checkoutVersion(root)).toMatch(new RegExp(`^${version.replaceAll('.', '\\.')}-dev`))
})

it('channelVersion reads the manifest that owns the surface version', () => {
  expect(channelVersion(root, 'core')).toBe(manifestVersion('apps/cli/package.json'))
  expect(channelVersion(root, 'desktop')).toBe(manifestVersion('apps/desktop/package.json'))
  expect(() => channelVersion(root, 'web')).toThrow(/Unknown version channel/)
})

it('checkoutVersion can identify a channel manifest', () => {
  const version = manifestVersion('apps/cli/package.json')
  expect(checkoutVersion(root, 'apps/cli/package.json').startsWith(`${version}-dev`)).toBeTruthy()
})
