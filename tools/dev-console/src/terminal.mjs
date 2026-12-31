// Opens the user's terminal in the checkout. No command or path comes from the
// browser; only the checkout root and the server environment decide the launch.

import { spawn } from 'node:child_process'
import { basename } from 'node:path'

const TOKEN_PATTERN = /"[^"]*"|'[^']*'|[^\s]+/g

export class TerminalOpenError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TerminalOpenError'
  }
}

function unquote(token) {
  if (token.length < 2) return token
  const first = token[0]
  const last = token[token.length - 1]
  if ((first === '"' || first === "'") && last === first) return token.slice(1, -1)
  return token
}

function parseCommand(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const tokens = (text.match(TOKEN_PATTERN) ?? []).map(unquote)
  if (!tokens.length || !tokens[0]) return null
  return { command: tokens[0], args: tokens.slice(1) }
}

function terminalName(command) {
  return basename(command)
    .toLowerCase()
    .replace(/\.(exe|cmd)$/, '')
}

function configuredSpec({ command, args }, root) {
  const name = terminalName(command)
  if (name === 'gnome-terminal') return { command, args: ['--working-directory', root, ...args] }
  if (name === 'konsole') return { command, args: ['--workdir', root, ...args] }
  if (name === 'xfce4-terminal') {
    return { command, args: ['--working-directory', root, ...args] }
  }
  if (name === 'kitty') return { command, args: ['--directory', root, ...args] }
  if (name === 'alacritty') return { command, args: ['--working-directory', root, ...args] }
  if (name === 'wezterm') return { command, args: ['start', '--cwd', root, ...args] }
  if (name === 'foot') return { command, args: [`--working-directory=${root}`, ...args] }
  if (name === 'wt') return { command, args: ['-d', root, ...args] }
  if (name === 'open') return { command, args: [...args, root] }
  return { command, args }
}

function platformCandidates(root, platform) {
  if (platform === 'darwin') {
    return [{ command: 'open', args: ['-a', 'Terminal', root] }]
  }
  if (platform === 'win32') {
    return [
      { command: 'wt.exe', args: ['-d', root] },
      { command: 'cmd.exe', args: ['/c', 'start', '', 'cmd.exe'] },
    ]
  }
  return [
    { command: 'x-terminal-emulator', args: [] },
    { command: 'gnome-terminal', args: ['--working-directory', root] },
    { command: 'konsole', args: ['--workdir', root] },
    { command: 'xfce4-terminal', args: ['--working-directory', root] },
    { command: 'kitty', args: ['--directory', root] },
    { command: 'alacritty', args: ['--working-directory', root] },
    { command: 'wezterm', args: ['start', '--cwd', root] },
    { command: 'foot', args: [`--working-directory=${root}`] },
    { command: 'xterm', args: [] },
  ]
}

function launch(spec, { cwd, env, platform, spawnImpl }) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawnImpl(spec.command, spec.args, {
        cwd,
        env,
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
      })
    } catch (error) {
      reject(error)
      return
    }
    let settled = false
    const settle = (callback, value) => {
      if (settled) return
      settled = true
      callback(value)
    }
    child.once('error', (error) => settle(reject, error))
    child.once('spawn', () => {
      child.unref?.()
      settle(resolve)
    })
  })
}

export async function openTerminal({
  root,
  env = process.env,
  platform = process.platform,
  spawnImpl = spawn,
}) {
  const configured = parseCommand(env.TERMINAL)
  const candidates = [
    ...(configured ? [configuredSpec(configured, root)] : []),
    ...platformCandidates(root, platform),
  ]
  const failures = []
  for (const spec of candidates) {
    try {
      await launch(spec, { cwd: root, env, platform, spawnImpl })
      return { command: spec.command, args: spec.args, configured: Boolean(configured) }
    } catch (error) {
      failures.push(`${spec.command}: ${error?.code ?? error?.message ?? 'failed'}`)
    }
  }
  const configuredHint = configured
    ? ` Configured terminal "${configured.command}" could not be opened.`
    : ''
  throw new TerminalOpenError(
    `No terminal could be opened.${configuredHint} Set $TERMINAL to your terminal command.${failures.length ? ` (${failures[0]})` : ''}`
  )
}
