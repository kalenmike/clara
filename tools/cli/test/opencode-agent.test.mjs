import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  agentHash,
  installAgentFile,
  readAgentManifest,
  removeAgentFile,
} from '../src/lib/opencode-agent.mjs'

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-agent-'))
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function source(dir, content = 'first version\n') {
  const path = join(dir, 'source.md')
  writeFileSync(path, content)
  return path
}

it('installs an agent and records its hash', (t) => {
  const dir = workspace(t)
  const destination = join(dir, 'agents', 'clara.md')
  const manifestPath = join(dir, 'agents', '.clara-policy-agents.json')
  const installed = installAgentFile({
    id: 'clara',
    source: source(dir),
    destination,
    manifestPath,
  })

  expect(installed.written).toBe(true)
  expect(readFileSync(destination, 'utf8')).toBe('first version\n')
  expect(readAgentManifest(manifestPath).agents.clara).toBe(agentHash('first version\n'))
})

it('updates an unmodified generated agent', (t) => {
  const dir = workspace(t)
  const destination = join(dir, 'agents', 'clara.md')
  const manifestPath = join(dir, 'agents', '.clara-policy-agents.json')
  const sourcePath = source(dir)
  installAgentFile({ id: 'clara', source: sourcePath, destination, manifestPath })

  writeFileSync(sourcePath, 'second version\n')
  const installed = installAgentFile({ id: 'clara', source: sourcePath, destination, manifestPath })

  expect(installed.written).toBe(true)
  expect(readFileSync(destination, 'utf8')).toBe('second version\n')
})

it('refuses to overwrite a user-authored agent', (t) => {
  const dir = workspace(t)
  const destination = join(dir, 'agents', 'clara.md')
  const manifestPath = join(dir, 'agents', '.clara-policy-agents.json')
  const sourcePath = source(dir)
  installAgentFile({ id: 'clara', source: sourcePath, destination, manifestPath })
  writeFileSync(destination, 'my own agent\n')

  expect(() =>
    installAgentFile({ id: 'clara', source: sourcePath, destination, manifestPath })
  ).toThrow(/Refusing to overwrite/)
  expect(readFileSync(destination, 'utf8')).toBe('my own agent\n')
})

it('force replaces a user-authored agent', (t) => {
  const dir = workspace(t)
  const destination = join(dir, 'agents', 'clara.md')
  const manifestPath = join(dir, 'agents', '.clara-policy-agents.json')
  const sourcePath = source(dir)
  installAgentFile({ id: 'clara', source: sourcePath, destination, manifestPath })
  writeFileSync(destination, 'my own agent\n')

  const installed = installAgentFile({
    id: 'clara',
    source: sourcePath,
    destination,
    manifestPath,
    force: true,
  })

  expect(installed.written).toBe(true)
  expect(readFileSync(destination, 'utf8')).toBe('first version\n')
})

it('removes only an unmodified generated agent', (t) => {
  const dir = workspace(t)
  const destination = join(dir, 'agents', 'clara.md')
  const manifestPath = join(dir, 'agents', '.clara-policy-agents.json')
  const sourcePath = source(dir)
  installAgentFile({ id: 'clara', source: sourcePath, destination, manifestPath })

  const removed = removeAgentFile({ id: 'clara', destination, manifestPath })
  expect(removed.removed).toBe(true)
  expect(existsSync(destination)).toBe(false)
  expect(readAgentManifest(manifestPath).agents.clara).toBe(undefined)
})

it('keeps a modified agent on removal', (t) => {
  const dir = workspace(t)
  const destination = join(dir, 'agents', 'clara.md')
  const manifestPath = join(dir, 'agents', '.clara-policy-agents.json')
  installAgentFile({ id: 'clara', source: source(dir), destination, manifestPath })
  writeFileSync(destination, 'my own agent\n')

  const removed = removeAgentFile({ id: 'clara', destination, manifestPath })
  expect(removed.kept).toBe(true)
  expect(existsSync(destination)).toBe(true)
})
