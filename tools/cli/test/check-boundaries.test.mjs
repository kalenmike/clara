import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cruise } from 'dependency-cruiser'
import { expect, it } from 'vitest'
import config from '../../../dependency-cruiser.config.mjs'
import { findResidualViolations } from '../src/commands/check-boundaries.mjs'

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

async function findGraphViolations(root) {
  const result = await cruise(['.'], {
    ...structuredClone(config.options),
    baseDir: root,
    validate: true,
    ruleSet: {
      forbidden: structuredClone(config.forbidden),
      allowed: structuredClone(config.allowed),
      allowedSeverity: config.allowedSeverity,
    },
    outputType: 'json',
  })
  const output = typeof result.output === 'string' ? JSON.parse(result.output) : result.output
  return output.summary.violations
}

function hasRule(violations, ruleName, from, to) {
  return violations.some(
    (violation) =>
      violation.rule.name === ruleName &&
      (from === undefined || violation.from === from) &&
      (to === undefined || violation.to === to || violation.unresolvedTo === to)
  )
}

it('a UI surface may not declare a second primitive library', (t) => {
  const root = fixture(t, {
    'apps/web/package.json': JSON.stringify({ dependencies: { '@base-ui/react': '^1.0.0' } }),
    'packages/panel/package.json': JSON.stringify({ devDependencies: { clsx: '^2.0.0' } }),
    'tools/lab/package.json': JSON.stringify({ dependencies: { '@clara/ui': 'workspace:*' } }),
  })

  const violations = findResidualViolations(root)

  expect(violations.some((value) => value.includes('apps/web/package.json'))).toBeTruthy()
  expect(violations.some((value) => value.includes('packages/panel/package.json'))).toBeTruthy()
  expect(violations.some((value) => value.includes('tools/lab/package.json'))).toBeFalsy()
})

it('the SDK may not import React', async (t) => {
  const root = fixture(t, {
    'packages/client/sdk/package.json': JSON.stringify({ dependencies: { react: '^19.0.0' } }),
    'packages/client/sdk/src/index.ts': "import { useState } from 'react'\n",
  })

  const graphViolations = await findGraphViolations(root)
  const residualViolations = findResidualViolations(root)

  expect(hasRule(graphViolations, 'sdk-forbidden-dependencies', undefined, 'react')).toBeTruthy()
  expect(residualViolations.some((value) => value.includes('depends on react'))).toBeTruthy()
})

it('the SDK may not import app source', async (t) => {
  const root = fixture(t, {
    'packages/client/sdk/src/index.ts': "import '../../../../apps/web/src/client.ts'\n",
  })

  const graphViolations = await findGraphViolations(root)

  expect(
    hasRule(
      graphViolations,
      'sdk-no-relative-apps',
      'packages/client/sdk/src/index.ts',
      '../../../../apps/web/src/client.ts'
    )
  ).toBeTruthy()
})

it('the example may only import the SDK packages', async (t) => {
  const root = fixture(t, {
    'examples/minimal-client/src/main.ts':
      "import { createClaraClient } from '@clara/api-client'\n",
  })

  const graphViolations = await findGraphViolations(root)

  expect(
    hasRule(
      graphViolations,
      'not-in-allowed',
      'examples/minimal-client/src/main.ts',
      '@clara/api-client'
    )
  ).toBeTruthy()
})

it('the TUI example may import the Node SDK entry and Node built-ins', async (t) => {
  const root = fixture(t, {
    'examples/minimal-tui/src/main.ts': [
      "import { createInterface } from 'node:readline/promises'",
      "import { connectClara } from '@clara/sdk/node'",
      "import { write } from './render.ts'",
      '',
    ].join('\n'),
  })

  expect(await findGraphViolations(root)).toEqual([])
  expect(findResidualViolations(root)).toEqual([])
})

it('the TUI example may not import a lower-level Clara package directly', async (t) => {
  const root = fixture(t, {
    'examples/minimal-tui/src/main.ts': "import { createClaraClient } from '@clara/api-client'\n",
  })

  const graphViolations = await findGraphViolations(root)

  expect(
    hasRule(
      graphViolations,
      'not-in-allowed',
      'examples/minimal-tui/src/main.ts',
      '@clara/api-client'
    )
  ).toBeTruthy()
})

it('an SDK package with only allowed imports is clean', async (t) => {
  const root = fixture(t, {
    'packages/client/sdk/package.json': JSON.stringify({
      dependencies: { '@clara/api-client': 'workspace:*' },
    }),
    'packages/client/sdk/src/index.ts': "import { createClaraClient } from '@clara/api-client'\n",
  })

  expect(await findGraphViolations(root)).toEqual([])
  expect(findResidualViolations(root)).toEqual([])
})

it('harness SDKs may only be imported inside their own adapter', async (t) => {
  const root = fixture(t, {
    'apps/web/src/main.ts': [
      "import { x } from '@opencode/client'",
      "import { y } from '@anthropic-ai/claude-agent-sdk'",
      '',
    ].join('\n'),
    'apps/adapters/opencode/src/index.ts': "import { x } from '@opencode/client'\n",
    'apps/adapters/claude/src/index.ts': [
      "import { y } from '@anthropic-ai/claude-agent-sdk'",
      "import { z } from '@earendil-works/pi-coding-agent'",
      '',
    ].join('\n'),
  })

  const graphViolations = await findGraphViolations(root)

  expect(
    hasRule(
      graphViolations,
      'harness-sdk-opencode-containment',
      'apps/web/src/main.ts',
      '@opencode/client'
    )
  ).toBeTruthy()
  expect(
    hasRule(
      graphViolations,
      'harness-sdk-opencode-containment',
      'apps/adapters/opencode/src/index.ts'
    )
  ).toBeFalsy()
  expect(
    hasRule(
      graphViolations,
      'harness-sdk-claude-containment',
      'apps/web/src/main.ts',
      '@anthropic-ai/claude-agent-sdk'
    )
  ).toBeTruthy()
  expect(
    hasRule(graphViolations, 'harness-sdk-claude-containment', 'apps/adapters/claude/src/index.ts')
  ).toBeFalsy()
  expect(
    hasRule(
      graphViolations,
      'harness-sdk-pi-forbidden',
      'apps/adapters/claude/src/index.ts',
      '@earendil-works/pi-coding-agent'
    )
  ).toBeTruthy()
})

it('harness SDK manifest declarations are rejected outside their adapter', (t) => {
  const root = fixture(t, {
    'apps/web/package.json': JSON.stringify({
      devDependencies: { '@opencode/client': '2.1.1' },
    }),
    'apps/adapters/opencode/package.json': JSON.stringify({
      dependencies: { '@opencode/client': '2.1.1' },
    }),
    'apps/adapters/pi/package.json': JSON.stringify({
      optionalDependencies: { '@earendil-works/pi-coding-agent': '1.5.0' },
    }),
  })

  const residualViolations = findResidualViolations(root)

  expect(residualViolations).toEqual([
    'apps/adapters/pi/package.json depends on @earendil-works/pi-coding-agent',
    'apps/web/package.json depends on @opencode/client',
  ])
})

it('the React SDK manifest may not declare forbidden dependencies', (t) => {
  const root = fixture(t, {
    'packages/client/sdk-react/package.json': JSON.stringify({
      dependencies: { '@clara/hub-server': 'workspace:*' },
      peerDependencies: { react: '^19.3.1' },
      devDependencies: { react: '^19.3.1', '@tauri-apps/api': '^2.0.0' },
    }),
  })

  expect(findResidualViolations(root)).toEqual([
    'packages/client/sdk-react/package.json depends on @clara/hub-server',
    'packages/client/sdk-react/package.json depends on @tauri-apps/api',
  ])
})

it('the Cloudflare deployment feature is isolated behind its loaders', async (t) => {
  const root = fixture(t, {
    'apps/hub/server/src/main.ts': [
      "import { load } from './features/cloudflare-deployment/loader.ts'",
      "import { deploy } from './features/cloudflare-deployment/deploy.ts'",
      '',
    ].join('\n'),
    'apps/hub/server/src/features/cloudflare-deployment/loader.ts': 'export const load = 1\n',
    'apps/hub/server/src/features/cloudflare-deployment/deploy.ts': 'export const deploy = 1\n',
    'apps/hub/server/src/other.ts':
      "import { deploy } from './features/cloudflare-deployment/deploy.ts'\n",
    'apps/hub/server/test/cloudflare.test.ts':
      "import { deploy } from '../src/features/cloudflare-deployment/deploy.ts'\n",
    'packages/panel/src/components/overview.tsx':
      "import { CloudflareRelaySlot } from '../features/cloudflare-deployment/loader.tsx'\n",
    'packages/panel/src/features/cloudflare-deployment/loader.tsx':
      'export const CloudflareRelaySlot = 1\n',
  })

  const graphViolations = await findGraphViolations(root)

  expect(
    hasRule(
      graphViolations,
      'cloudflare-feature-isolation',
      'apps/hub/server/src/main.ts',
      'apps/hub/server/src/features/cloudflare-deployment/deploy.ts'
    )
  ).toBeTruthy()
  expect(
    hasRule(
      graphViolations,
      'cloudflare-feature-isolation',
      'apps/hub/server/src/other.ts',
      'apps/hub/server/src/features/cloudflare-deployment/deploy.ts'
    )
  ).toBeTruthy()
  expect(
    graphViolations.filter((violation) => violation.from === 'apps/hub/server/src/main.ts')
  ).toHaveLength(1)
  expect(graphViolations.some((violation) => violation.from.includes('/test/'))).toBeFalsy()
  expect(graphViolations.some((violation) => violation.from.includes('loader.ts'))).toBeFalsy()
  expect(
    graphViolations.some((violation) => violation.from.includes('packages/panel/src/components'))
  ).toBeFalsy()
})

it('the residual Cloudflare guard catches non-static feature paths', (t) => {
  const root = fixture(t, {
    'apps/hub/server/src/dynamic.ts': [
      'const name = "deploy"',
      'export const featurePath = `./features/cloudflare-deployment/${name}.ts`',
      '',
    ].join('\n'),
    'apps/hub/server/test/dynamic.test.ts':
      'export const featurePath = `./features/cloudflare-deployment/${name}.ts`\n',
    'apps/hub/server/src/loader-reference.ts':
      "export const loaderPath = './features/cloudflare-deployment/loader.ts'\n",
  })

  const residualViolations = findResidualViolations(root)

  expect(residualViolations).toEqual([
    'apps/hub/server/src/dynamic.ts imports the Cloudflare deployment feature outside its loader',
  ])
})

it('the terminal app may use its own relative modules but not another app', async (t) => {
  const root = fixture(t, {
    'apps/tui/src/main.tsx': [
      "import './components/App.tsx'",
      "import '../../web/src/main.tsx'",
      '',
    ].join('\n'),
    'apps/tui/src/components/App.tsx': 'export const App = 1\n',
    'apps/web/src/main.tsx': 'export const Web = 1\n',
  })

  const graphViolations = await findGraphViolations(root)

  expect(hasRule(graphViolations, 'tui-no-foreign-apps')).toBeTruthy()
  expect(
    graphViolations.every((violation) => violation.from === 'apps/tui/src/main.tsx')
  ).toBeTruthy()
  expect(
    graphViolations.some((violation) => violation.to === 'apps/tui/src/components/App.tsx')
  ).toBeFalsy()
})

it('the residual node protocol guard rejects bare Node built-ins on SDK-only surfaces', (t) => {
  const root = fixture(t, {
    'examples/minimal-tui/src/main.ts': "import { readFileSync } from 'fs'\n",
    'apps/tui/src/main.tsx':
      "import { readFile } from 'fs/promises'\nimport { join } from 'node:path'\n",
  })

  const residualViolations = findResidualViolations(root)

  expect(residualViolations).toEqual([
    'apps/tui/src/main.tsx imports bare Node built-in fs/promises',
    'examples/minimal-tui/src/main.ts imports bare Node built-in fs',
  ])
})

it('the OpenCode /api/ guard rejects direct route, harness, and push files', (t) => {
  const root = fixture(t, {
    'apps/hub/server/src/api/routes/sessions.ts': "const url = '/api/session'\n",
    'apps/hub/server/src/api/routes/nested/deep.ts': "const url = '/api/session'\n",
    'apps/hub/server/src/harness/manager.ts': 'export const path = `/api/${"session"}`\n',
    'apps/hub/server/src/push/service.ts': 'export const path = "/v1/threads"\n',
  })

  const residualViolations = findResidualViolations(root)

  expect(residualViolations).toEqual([
    'apps/hub/server/src/api/routes/sessions.ts contains an OpenCode /api/ path',
    'apps/hub/server/src/harness/manager.ts contains an OpenCode /api/ path',
  ])
})
