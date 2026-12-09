import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { findThreadNamingViolations } from '../src/commands/check-threads.mjs'

const checker = fileURLToPath(new URL('../src/commands/check-threads.mjs', import.meta.url))

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'clara-threads-'))
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function write(root, path, content) {
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
}

const TOKENS = [
  'const a = ClaraSession',
  'const b = claraSession',
  "const c = { sessionID: 's1' }",
  "fetch('/v1/sessions')",
  "fetch('/v1/activity/sessions')",
  "fetch('/harness/v1/sessions')",
  "fetch('/panel/api/v1/session')",
  "db.exec('CREATE TABLE clara_sessions (session_id TEXT)')",
  "db.exec('CREATE TABLE panel_sessions (id TEXT)')",
  'const d = origin_session_id',
  'class PanelSession {}',
  'const e = SessionWording',
  'useSessionWording()',
  "const f = 'Brief Complete'",
  '<KeyValue label="Sessions" />',
].join('\n')

const RULE_IDS = [
  'ClaraSession',
  'claraSession',
  'sessionID',
  'v1Sessions',
  'v1ActivitySessions',
  'harnessV1Sessions',
  'panelApiSession',
  'claraSessions',
  'sessionIdColumn',
  'originSessionId',
  'panelSessions',
  'PanelSession',
  'SessionWording',
  'useSessionWording',
  'briefComplete',
  'bareSession',
]

it('detects every forbidden Clara session identifier', (t) => {
  const root = workspace(t)
  write(root, 'apps/web/src/example.tsx', TOKENS)

  const found = findThreadNamingViolations(root)
  const rules = new Set(found.map((violation) => violation.rule))
  for (const id of RULE_IDS) expect(rules.has(id), `missing ${id}`).toBeTruthy()
  expect(found.every((violation) => violation.file === 'apps/web/src/example.tsx')).toBeTruthy()
})

it('allows harness-native session code inside adapters', (t) => {
  const root = workspace(t)
  write(root, 'apps/adapters/opencode/src/handler.ts', "const sessionID = 's1'\n")
  write(root, 'apps/adapters/claude/src/sdk.ts', 'const id = message.session_id\n')
  write(root, 'apps/adapters/pi/src/manager.ts', 'interface Handle { sessionID: string }\n')
  write(root, 'packages/adapters/runtime/src/example.ts', 'const session_id = 1\n')
  write(root, 'packages/adapters/binding/src/example.ts', "type ID = 'sessionID'\n")
  write(root, 'packages/adapters/runner/src/example.ts', 'const x = sessionID\n')

  expect(findThreadNamingViolations(root)).toEqual([])
})

it('allows browser storage, MCP transport, and the worktree command', (t) => {
  const root = workspace(t)
  write(root, 'apps/web/src/store.ts', "sessionStorage.getItem('key')\n")
  write(
    root,
    'apps/engine/src/server.ts',
    "const sessionID = req.headers['mcp-session-id']\nif (mcpSessions.has(sessionID)) {}\n"
  )
  write(root, 'docs/development.md', 'pnpm task session start my-change\n')

  expect(findThreadNamingViolations(root)).toEqual([])
})

it('allows legacy migration SQL and fixtures', (t) => {
  const root = workspace(t)
  write(
    root,
    'apps/hub/server/src/store/database.ts',
    'CREATE TABLE clara_sessions (session_id TEXT);\nCREATE TABLE panel_sessions (id TEXT);\n' +
      "this.copyColumn('runs', 'origin_session_id', 'origin_thread_id', 'TEXT')\n"
  )
  write(
    root,
    'apps/hub/server/test/thread-migration.test.ts',
    "expect('clara_sessions').toBe(true)\n"
  )
  write(root, 'apps/hub/server/test/project-migration.test.ts', "expect('session_id').toBe(true)\n")
  write(
    root,
    'packages/orchestration/engine/src/store.ts',
    "this.copyColumn('runs', 'origin_session_id', 'origin_thread_id', 'TEXT')\n"
  )
  write(
    root,
    'packages/orchestration/engine/test/store-migration.test.ts',
    "expect(columns).not.toContain('session_id')\n"
  )

  expect(findThreadNamingViolations(root)).toEqual([])
})

it('allows historical records but not active docs', (t) => {
  const root = workspace(t)
  write(root, 'docs/records/001-history.md', '# Sessions\n\nsessionID\nclara_sessions\n')
  write(root, 'docs/features/threads.md', '# Sessions\n')

  const found = findThreadNamingViolations(root)
  expect(found.map((violation) => [violation.file, violation.rule])).toEqual([
    ['docs/features/threads.md', 'bareSession'],
  ])
})

it('still flags the old panel session path after the login rename', (t) => {
  const root = workspace(t)
  write(root, 'apps/web/src/auth.ts', "fetch('/panel/api/v1/session')\n")
  write(root, 'apps/web/src/login.ts', "fetch('/panel/api/v1/login')\n")

  const found = findThreadNamingViolations(root)
  expect(found.map((violation) => [violation.file, violation.label])).toEqual([
    ['apps/web/src/auth.ts', '/panel/api/v1/session'],
  ])
})

it('flags user-facing bare session labels, including connection tables', (t) => {
  const root = workspace(t)
  write(root, 'apps/web/src/panel.tsx', '<h2>Sessions</h2>\n')
  write(root, 'apps/web/src/prose.ts', "const note = 'a browser session ends here'\n")
  write(
    root,
    'packages/panel/src/components/clients-table.tsx',
    '<th scope="col">\n  Session\n</th>\n'
  )
  write(
    root,
    'packages/panel/src/components/traffic-card.tsx',
    '<KeyValue label="Sessions">0</KeyValue>\n'
  )

  const found = findThreadNamingViolations(root)
  expect(found.map((violation) => [violation.file, violation.rule])).toEqual([
    ['apps/web/src/panel.tsx', 'bareSession'],
    ['packages/panel/src/components/clients-table.tsx', 'bareSession'],
    ['packages/panel/src/components/traffic-card.tsx', 'bareSession'],
  ])
})

it('the command prints a clean result and a violation report', (t) => {
  const clean = workspace(t)
  write(clean, 'apps/web/src/thread.ts', 'const threadID = id\n')
  const cleanResult = spawnSync(process.execPath, [checker, '--root', clean], { encoding: 'utf8' })
  expect(cleanResult.status, cleanResult.stderr).toBe(0)
  expect(cleanResult.stdout).toMatch(/Thread naming is clean\./)

  const dirty = workspace(t)
  write(dirty, 'apps/web/src/session.ts', 'const id = sessionID\n')
  const dirtyResult = spawnSync(process.execPath, [checker, '--root', dirty, '--json'], {
    encoding: 'utf8',
  })
  expect(dirtyResult.status).toBe(1)
  const report = JSON.parse(dirtyResult.stdout)
  expect(report.ok).toBe(false)
  expect(report.violations[0].file).toBe('apps/web/src/session.ts')
  expect(report.violations[0].rule).toBe('sessionID')
})
