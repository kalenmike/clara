import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { findBoundaryViolations } from '../src/commands/check-boundaries.mjs'

function fixture(t, tree) {
  const base = mkdtempSync(join(tmpdir(), 'clara-boundaries-'))
  t.onTestFinished(() => rmSync(base, { recursive: true, force: true }))
  for (const [path, content] of Object.entries(tree)) {
    const full = join(base, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
  return base
}

it('the SDK may not import React', (t) => {
  const root = fixture(t, {
    'packages/client/sdk/package.json': JSON.stringify({ dependencies: { react: '^19.0.0' } }),
    'packages/client/sdk/src/index.ts': "import { useState } from 'react'\n",
  })

  const violations = findBoundaryViolations(root)

  expect(violations.some((value) => value.includes('imports react'))).toBeTruthy()
  expect(violations.some((value) => value.includes('depends on react'))).toBeTruthy()
})

it('the SDK may not import app source', (t) => {
  const root = fixture(t, {
    'packages/client/sdk/src/index.ts': "import '../../../../apps/web/src/client.ts'\n",
  })

  const violations = findBoundaryViolations(root)

  expect(violations.some((value) => value.includes('apps/web'))).toBeTruthy()
})

it('the example may only import the SDK packages', (t) => {
  const root = fixture(t, {
    'examples/minimal-client/src/main.ts':
      "import { createClaraClient } from '@clara/api-client'\n",
  })

  const violations = findBoundaryViolations(root)

  expect(violations.some((value) => value.includes('@clara/api-client'))).toBeTruthy()
})

it('the TUI example may import the Node SDK entry and Node built-ins', (t) => {
  const root = fixture(t, {
    'examples/minimal-tui/src/main.ts': [
      "import { createInterface } from 'node:readline/promises'",
      "import { connectClara } from '@clara/sdk/node'",
      "import { write } from './render.ts'",
      '',
    ].join('\n'),
  })

  expect(findBoundaryViolations(root)).toEqual([])
})

it('the TUI example may not import a lower-level Clara package directly', (t) => {
  const root = fixture(t, {
    'examples/minimal-tui/src/main.ts': "import { createClaraClient } from '@clara/api-client'\n",
  })

  const violations = findBoundaryViolations(root)

  expect(violations.some((value) => value.includes('@clara/api-client'))).toBeTruthy()
})

it('an SDK package with only allowed imports is clean', (t) => {
  const root = fixture(t, {
    'packages/client/sdk/package.json': JSON.stringify({
      dependencies: { '@clara/api-client': 'workspace:*' },
    }),
    'packages/client/sdk/src/index.ts': "import { createClaraClient } from '@clara/api-client'\n",
  })

  expect(findBoundaryViolations(root)).toEqual([])
})
