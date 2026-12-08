// Shared constants and process helpers for the checkout Lab command.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { root, run } from './router.mjs'

function labEntry(repoRoot = root) {
  return join(repoRoot, 'tools', 'lab', 'dist', 'server', 'index.js')
}

function labSource(repoRoot = root) {
  return join(repoRoot, 'tools', 'lab', 'server', 'index.ts')
}

function labCheckCommand(options = {}, repoRoot = root) {
  const entry = labEntry(repoRoot)
  if (existsSync(entry)) {
    return { command: process.execPath, args: [entry, 'check', ...labArgs(options)] }
  }
  const source = labSource(repoRoot)
  if (existsSync(source)) {
    return {
      command: process.execPath,
      args: ['--experimental-strip-types', '--no-warnings', source, 'check', ...labArgs(options)],
    }
  }
  return undefined
}

function labArgs(options = {}) {
  const args = []
  if (options.workspace) args.push('--workspace', options.workspace)
  if (options.target) args.push('--target', options.target)
  if (options.config) args.push('--config', options.config)
  if (options.port) args.push('--port', String(options.port))
  if (options.open === false) args.push('--no-open')
  if (options.json) args.push('--json')
  return args
}

export function runLabCheck(options = {}, repoRoot = root) {
  const command = labCheckCommand(options, repoRoot)
  if (!command) throw new Error('Clara Lab is not built. Run `pnpm build` first.')
  return run(command.command, command.args, { cwd: repoRoot })
}
