import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { channelVersion, checkoutVersion, devVersion } from '../../build/version.mjs'
import { root } from '../src/lib/router.mjs'

function manifestVersion(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8')).version
}

test('devVersion tags a checkout build with its commit', () => {
  assert.equal(devVersion('0.1.0', 'abc1234'), '0.1.0-dev+abc1234')
  assert.equal(devVersion('0.1.0', ''), '0.1.0-dev+local')
})

test('checkoutVersion identifies the repository', () => {
  const version = manifestVersion('package.json')
  assert.match(checkoutVersion(root), new RegExp(`^${version.replaceAll('.', '\\.')}-dev`))
})

test('channelVersion reads the manifest that owns the surface version', () => {
  assert.equal(channelVersion(root, 'core'), manifestVersion('apps/cli/package.json'))
  assert.equal(channelVersion(root, 'desktop'), manifestVersion('apps/desktop/package.json'))
  assert.throws(() => channelVersion(root, 'web'), /Unknown version channel/)
})

test('checkoutVersion can identify a channel manifest', () => {
  const version = manifestVersion('apps/cli/package.json')
  assert.ok(checkoutVersion(root, 'apps/cli/package.json').startsWith(`${version}-dev`))
})
