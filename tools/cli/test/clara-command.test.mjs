import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  MCP_COMMAND_MARKER,
  commandBody,
  commandPath,
  installCommand,
  removeGeneratedCommand,
} from '../src/lib/clara-command.mjs'

function configHome(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clara-command-'))
  const previous = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = dir
  t.onTestFinished(() => {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = previous
    rmSync(dir, { recursive: true, force: true })
  })
  return join(dir, 'opencode', 'commands', 'pipeline.md')
}

const legacy = `---
description: Start a Clara orchestration pipeline for this request
---

Start a Clara orchestration pipeline for the following request.

Request:
$ARGUMENTS

Call the \`clara_start\` tool with:
- \`prompt\`: the complete request above.

Then read the returned work order and follow it. Do not just describe the pipeline.
`

it('the installed command is the manual MCP work-order path', () => {
  const body = commandBody()
  expect(body).toMatch(new RegExp(MCP_COMMAND_MARKER))
  expect(body).toMatch(/manual MCP mode/)
  expect(body).toMatch(/clara_complete/)
  expect(body).not.toMatch(/In conductor mode/)
  expect(body).not.toMatch(/`workspace`/)
  expect(body).not.toMatch(/`target`/)
})

it('installs the manual command and keeps a user-authored command', (t) => {
  const path = configHome(t)
  const installed = installCommand()
  expect(installed.written).toBe(true)
  expect(readFileSync(path, 'utf8')).toMatch(new RegExp(MCP_COMMAND_MARKER))

  writeFileSync(path, 'Review $ARGUMENTS for bugs.\n')
  const kept = installCommand()
  expect(kept.kept).toBe(true)
  expect(readFileSync(path, 'utf8')).toBe('Review $ARGUMENTS for bugs.\n')
})

it('updates an old generated command without force', (t) => {
  const path = configHome(t)
  installCommand()
  writeFileSync(path, legacy)

  const installed = installCommand()
  expect(installed.written).toBe(true)
  expect(readFileSync(path, 'utf8')).toMatch(new RegExp(MCP_COMMAND_MARKER))
})

it('removes an old generated command', (t) => {
  const path = configHome(t)
  installCommand()
  writeFileSync(path, legacy)

  const removed = removeGeneratedCommand()
  expect(removed.removed).toBe(true)
  expect(existsSync(path)).toBe(false)
})

it('keeps the manual MCP command when removing the adapter command', (t) => {
  const path = configHome(t)
  installCommand()
  const before = readFileSync(path, 'utf8')

  const removed = removeGeneratedCommand()
  expect(removed.kept).toBe(true)
  expect(readFileSync(path, 'utf8')).toBe(before)
})

it('keeps a user-authored command', (t) => {
  const path = configHome(t)
  installCommand()
  writeFileSync(path, 'Review $ARGUMENTS for bugs.\n')

  const removed = removeGeneratedCommand()
  expect(removed.kept).toBe(true)
  expect(existsSync(commandPath())).toBe(true)
})
