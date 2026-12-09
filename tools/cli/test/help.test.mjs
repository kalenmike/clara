import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
}

it('top-level help lists task groups', () => {
  const result = run(['--help'])
  expect(result.status).toBe(0)
  expect(result.stdout).toMatch(/^Usage:\n {2}pnpm task <command> \[options\]$/m)
  expect(result.stdout).toMatch(/Workflows:\n {2}session\s+Manage task worktrees/)
  expect(result.stdout).toMatch(
    / {2}checkout\s+Checkout-only maintenance the installed clara command cannot do\./
  )
  expect(result.stdout).toMatch(
    / {2}cli\s+Install, smoke-test, or reinstall the packaged `clara` command\./
  )
  expect(result.stdout).toMatch(
    / {2}tui\s+Build, install, smoke-test, or reinstall the Clara terminal client\./
  )
  expect(result.stdout).toMatch(/ {2}hub\s+Build the headless hub archive\./)
  expect(result.stdout).toMatch(/Reference:\n {2}scripts\s+Show grouped direct pnpm scripts$/m)
  expect(result.stdout).not.toMatch(/^Artifacts:|^Options:/m)
  expect(result.stdout).toMatch(/pnpm task deploy web/)
  expect(result.stdout).toMatch(/pnpm task release cli --version 0\.2\.0/)
  expect(result.stdout).toMatch(/pnpm task desktop reinstall --dry-run/)
})

it('checkout help lists rebuild, mcp, and lab', () => {
  const result = run(['checkout', '--help'])
  expect(result.status).toBe(0)
  expect(result.stdout).toMatch(/^Usage:\n {2}pnpm task checkout <command> \[options\]$/m)
  expect(result.stdout).toMatch(/rebuild\s+Snapshot, rebuild, restart, and verify/)
  expect(result.stdout).toMatch(/mcp\s+Install or remove the OpenCode MCP bridge/)
  expect(result.stdout).toMatch(/lab\s+Validate package targets/)
})

it('checkout rebuild help matches the help subcommand', () => {
  const routed = run(['help', 'checkout', 'rebuild'])
  const direct = run(['checkout', 'rebuild', '--help'])
  const positional = run(['checkout', 'rebuild', 'help'])
  expect(routed.status, routed.stderr).toBe(0)
  expect(direct.status, direct.stderr).toBe(0)
  expect(positional.status, positional.stderr).toBe(0)
  expect(direct.stdout).toBe(routed.stdout)
  expect(positional.stdout).toBe(routed.stdout)
  expect(direct.stdout).toMatch(/pnpm task checkout rebuild <status\|build\|/)
  expect(direct.stdout).toMatch(/--dry-run/)
  expect(direct.stdout).toMatch(/--manage-external/)
  expect(direct.stdout).toMatch(/status\s+Capture the services/)
})

it('checkout rebuild forwards subcommands to the rebuild script', () => {
  const result = run(['checkout', 'rebuild', 'status', '--help'])
  expect(result.status).toBe(0)
  expect(result.stdout).toMatch(/pnpm task checkout rebuild <status\|build\|/)
})

it('checkout mcp help lists the bridge actions and options', () => {
  const result = run(['checkout', 'mcp', '--help'])
  expect(result.status).toBe(0)
  expect(result.stdout).toMatch(/install\|uninstall\|status\|config/)
  expect(result.stdout).toMatch(/--api/)
  expect(result.stdout).toMatch(/--no-start/)
  expect(result.stdout).toMatch(/pnpm task checkout mcp status/)
})

it('checkout lab check help lists its options', () => {
  const result = run(['checkout', 'lab', 'check', '--help'])
  expect(result.status).toBe(0)
  expect(result.stdout).toMatch(/pnpm task checkout lab check/)
  expect(result.stdout).toMatch(/--workspace <path>/)
  expect(result.stdout).toMatch(/--target <ref>/)
  expect(result.stdout).toMatch(/--config <path>/)
  expect(result.stdout).toMatch(/--json/)
})

it('checkout lab check rejects an unknown option', () => {
  const result = run(['checkout', 'lab', 'check', '--bogus'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/Unknown option for checkout lab check: --bogus/)
})

it('session help still lists start, list, and close', () => {
  const result = run(['session', '--help'])
  expect(result.status).toBe(0)
  expect(result.stdout).toMatch(/start\s+Create a worktree and branch/)
  expect(result.stdout).toMatch(/list\s+List task worktrees/)
  expect(result.stdout).toMatch(/close\s+Check, merge, and remove/)
})

it('an unknown command reports the parent help', () => {
  const result = run(['bogus'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/Unknown command: bogus/)
  expect(result.stdout).toMatch(/Workflows:/)
})
