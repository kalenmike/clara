import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
}

test('top-level help lists task groups', () => {
  const result = run(['--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /^Usage:\n {2}pnpm task <command> \[options\]$/m)
  assert.match(result.stdout, /Workflows:\n {2}session\s+Manage task worktrees/)
  assert.match(
    result.stdout,
    / {2}checkout\s+Checkout-only maintenance the installed clara command cannot do\./
  )
  assert.match(
    result.stdout,
    / {2}cli\s+Install, smoke-test, or reinstall the packaged `clara` command\./
  )
  assert.match(
    result.stdout,
    / {2}tui\s+Build, install, smoke-test, or reinstall the Clara terminal client\./
  )
  assert.match(result.stdout, / {2}hub\s+Build the headless hub archive\./)
  assert.match(result.stdout, /Reference:\n {2}scripts\s+Show grouped direct pnpm scripts$/m)
  assert.doesNotMatch(result.stdout, /^Artifacts:|^Options:/m)
  assert.match(result.stdout, /pnpm task deploy web/)
  assert.match(result.stdout, /pnpm task release cli --version 0\.2\.0/)
  assert.match(result.stdout, /pnpm task desktop reinstall --dry-run/)
})

test('checkout help lists rebuild, mcp, and lab', () => {
  const result = run(['checkout', '--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /^Usage:\n {2}pnpm task checkout <command> \[options\]$/m)
  assert.match(result.stdout, /rebuild\s+Snapshot, rebuild, restart, and verify/)
  assert.match(result.stdout, /mcp\s+Install or remove the OpenCode MCP bridge/)
  assert.match(result.stdout, /lab\s+Validate package targets/)
})

test('checkout rebuild help matches the help subcommand', () => {
  const routed = run(['help', 'checkout', 'rebuild'])
  const direct = run(['checkout', 'rebuild', '--help'])
  const positional = run(['checkout', 'rebuild', 'help'])
  assert.equal(routed.status, 0, routed.stderr)
  assert.equal(direct.status, 0, direct.stderr)
  assert.equal(positional.status, 0, positional.stderr)
  assert.equal(direct.stdout, routed.stdout)
  assert.equal(positional.stdout, routed.stdout)
  assert.match(direct.stdout, /pnpm task checkout rebuild <status\|build\|/)
  assert.match(direct.stdout, /--dry-run/)
  assert.match(direct.stdout, /--manage-external/)
  assert.match(direct.stdout, /status\s+Capture the services/)
})

test('checkout rebuild forwards subcommands to the rebuild script', () => {
  const result = run(['checkout', 'rebuild', 'status', '--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /pnpm task checkout rebuild <status\|build\|/)
})

test('checkout mcp help lists the bridge actions and options', () => {
  const result = run(['checkout', 'mcp', '--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /install\|uninstall\|status\|config/)
  assert.match(result.stdout, /--api/)
  assert.match(result.stdout, /--no-start/)
  assert.match(result.stdout, /pnpm task checkout mcp status/)
})

test('checkout lab check help lists its options', () => {
  const result = run(['checkout', 'lab', 'check', '--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /pnpm task checkout lab check/)
  assert.match(result.stdout, /--workspace <path>/)
  assert.match(result.stdout, /--target <ref>/)
  assert.match(result.stdout, /--config <path>/)
  assert.match(result.stdout, /--json/)
})

test('checkout lab check rejects an unknown option', () => {
  const result = run(['checkout', 'lab', 'check', '--bogus'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /Unknown option for checkout lab check: --bogus/)
})

test('session help still lists start, list, and close', () => {
  const result = run(['session', '--help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /start\s+Create a worktree and branch/)
  assert.match(result.stdout, /list\s+List task worktrees/)
  assert.match(result.stdout, /close\s+Check, merge, and remove/)
})

test('an unknown command reports the parent help', () => {
  const result = run(['bogus'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /Unknown command: bogus/)
  assert.match(result.stdout, /Workflows:/)
})
