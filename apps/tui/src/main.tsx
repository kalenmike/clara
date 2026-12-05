#!/usr/bin/env node
import { render } from 'ink'
import { App } from './App.tsx'
import { logoPlainRows, LOGO_WIDTH } from './brand/logo.ts'
import { HELP, parseArgs } from './cli.ts'
import { planSend } from './commands/dispatch.ts'
import { parseLocalCommand } from './commands/local.ts'
import { createMouseInput, DISABLE_MOUSE, ENABLE_MOUSE, mouseEnabled } from './input/mouse.ts'
import type { TuiOptions } from './types.ts'
import { tuiVersion } from './version.ts'

const ENTER_ALT_SCREEN = '\u001b[?1049h'
const LEAVE_ALT_SCREEN = '\u001b[?1049l'
const HIDE_CURSOR = '\u001b[?25l'
const SHOW_CURSOR = '\u001b[?25h'
const MAX_PENDING_FAILURES = 5

/**
 * A background promise that rejects must not end the terminal session. Keep it
 * alive and hold the message until the alternate screen is restored, because a
 * raw stderr write while Ink owns the frame corrupts the display.
 */
const pendingFailures: unknown[] = []

function installProcessGuards(): void {
  process.on('unhandledRejection', (cause) => {
    if (process.env.CLARA_TUI_NO_ALT_SCREEN === '1') {
      process.stderr.write(`clara: unhandled rejection: ${errorMessage(cause)}\n`)
      return
    }
    if (pendingFailures.length < MAX_PENDING_FAILURES) pendingFailures.push(cause)
  })
}

function flushPendingFailures(): void {
  if (pendingFailures.length === 0) return
  for (const cause of pendingFailures.splice(0)) {
    process.stderr.write(`clara: unhandled rejection: ${errorMessage(cause)}\n`)
  }
}

function main(): void {
  installProcessGuards()

  let options: TuiOptions
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (cause) {
    process.stderr.write(`${errorMessage(cause)}\n${HELP}\n`)
    process.exitCode = 1
    return
  }

  if (options.help) {
    process.stdout.write(`${HELP}\n`)
    return
  }
  if (options.version) {
    process.stdout.write(`${tuiVersion()}\n`)
    return
  }
  if (options.selfCheck) {
    runSelfCheck()
    return
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write('Clara TUI needs an interactive terminal.\n')
    process.exitCode = 1
    return
  }

  enterFullScreen()
  const mouse = mouseEnabled() ? createMouseInput(process.stdin) : undefined
  const app = render(<App options={options} wheel={mouse?.subscribe} />, {
    stdin: mouse?.stdin ?? process.stdin,
    kittyKeyboard: { mode: 'auto' },
    exitOnCtrlC: false,
  })
  void app.waitUntilExit().finally(() => {
    mouse?.dispose()
    leaveFullScreen()
  })
}

function enterFullScreen(): void {
  if (process.env.CLARA_TUI_NO_ALT_SCREEN !== '1') {
    process.stdout.write(ENTER_ALT_SCREEN + HIDE_CURSOR)
  }
  if (mouseEnabled()) process.stdout.write(ENABLE_MOUSE)
  process.once('exit', leaveFullScreen)
}

function leaveFullScreen(): void {
  if (mouseEnabled()) process.stdout.write(DISABLE_MOUSE)
  if (process.env.CLARA_TUI_NO_ALT_SCREEN !== '1') {
    process.stdout.write(SHOW_CURSOR + LEAVE_ALT_SCREEN)
    flushPendingFailures()
  }
}

function runSelfCheck(): void {
  const version = tuiVersion()
  const logo = logoPlainRows()
  const local = parseLocalCommand('/spaces')
  const localPlan = planSend('/spaces', { harnessCommands: ['spaces', 'review'] })
  const harnessPlan = planSend('/opencode:review src', {
    harnessCommands: ['review'],
    harnessKind: 'opencode',
  })
  const checks: Array<[boolean, string]> = [
    [version.length > 0, `version ${version}`],
    [logo.length === 4 && logo[0]?.length === LOGO_WIDTH, 'pixel logo rows'],
    [local?.name === 'spaces', 'local command parsing'],
    [localPlan?.kind === 'local', 'reserved command wins'],
    [harnessPlan?.kind === 'command' && harnessPlan.name === 'review', 'harness escape'],
    [HELP.includes('/spaces'), 'local command list'],
    [HELP.includes('Alt+1..5'), 'Space shortcuts'],
    [HELP.includes('Alt+H'), 'help shortcut'],
    [HELP.includes('Shift+Up'), 'scroll shortcuts'],
  ]

  process.stdout.write(`Node ${process.version}\n`)
  for (const [ok, label] of checks) {
    process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${label}\n`)
  }
  const failed = checks.filter(([ok]) => !ok)
  if (failed.length > 0) process.exitCode = 1
  else process.stdout.write('Offline self-check passed.\n')
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

try {
  main()
} catch (cause) {
  leaveFullScreen()
  process.stderr.write(`${errorMessage(cause)}\n`)
  process.exitCode = 1
}
