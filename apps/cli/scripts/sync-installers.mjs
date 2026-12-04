#!/usr/bin/env node
// Keep the CLI's copy of the one-line installers in sync with the canonical
// templates owned by the registry site.
//
//   node apps/cli/scripts/sync-installers.mjs [--check]
//
// The registry build renders `apps/registry/templates/install.sh` and
// `install.ps1` with the published base URL and public key. The packaged
// command ships the same templates with their placeholders intact so a caller
// can render them for a local or alternate registry.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../..')
const templates = join(repoRoot, 'apps', 'registry', 'templates')
const check = process.argv.includes('--check')
const files = ['install.sh', 'install.ps1']
let drifted = false

for (const name of files) {
  const source = readFileSync(join(templates, name), 'utf8')
  const target = join(here, name)
  if (check) {
    let current = ''
    try {
      current = readFileSync(target, 'utf8')
    } catch {
      // Missing copies are drift too.
    }
    if (current !== source) {
      console.error(
        `installers: ${name} is out of date; run node apps/cli/scripts/sync-installers.mjs`
      )
      drifted = true
    }
    continue
  }
  writeFileSync(target, source, { mode: name.endsWith('.sh') ? 0o755 : 0o644 })
  console.log(`installers: wrote ${target}`)
}

if (drifted) process.exit(1)
if (check) console.log('installers: CLI copies match apps/registry/templates')
