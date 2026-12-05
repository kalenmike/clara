#!/usr/bin/env node
import { render } from 'ink'
import { App } from './App.tsx'
import { logoPlainRows, LOGO_WIDTH } from './brand/logo.ts'
import { HELP, parseArgs } from './cli.ts'
import { planSend } from './commands/dispatch.ts'
import { parseLocalCommand } from './commands/local.ts'
import { DEMO_SLOTS, DEMO_THREADS, DEMO_TRANSCRIPT } from './demo/fixtures.ts'
import type { TuiOptions } from './types.ts'
import { tuiVersion } from './version.ts'

const ENTER_ALT_SCREEN = '\u001b[?1049h'
const LEAVE_ALT_SCREEN = '\u001b[?1049l'
const HIDE_CURSOR = '\u001b[?25l'
const SHOW_CURSOR = '\u001b[?25h'

function main(): void {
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
  const app = render(<App options={options} />, { exitOnCtrlC: false })
  void app.waitUntilExit().finally(leaveFullScreen)
}

function enterFullScreen(): void {
  if (process.env.CLARA_TUI_NO_ALT_SCREEN === '1') return
  process.stdout.write(ENTER_ALT_SCREEN + HIDE_CURSOR)
  process.once('exit', leaveFullScreen)
}

function leaveFullScreen(): void {
  if (process.env.CLARA_TUI_NO_ALT_SCREEN === '1') return
  process.stdout.write(SHOW_CURSOR + LEAVE_ALT_SCREEN)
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
    [DEMO_SLOTS.length === 5, 'five Space slots'],
    [DEMO_SLOTS.filter((slot) => slot.space).length === 2, 'filled Space slots'],
    [DEMO_THREADS.length === 3, 'three demo threads'],
    [DEMO_TRANSCRIPT.length > 0, 'demo transcript'],
    [logo.length === 4 && logo[0]?.length === LOGO_WIDTH, 'pixel logo rows'],
    [local?.name === 'spaces', 'local command parsing'],
    [localPlan?.kind === 'local', 'reserved command wins'],
    [harnessPlan?.kind === 'command' && harnessPlan.name === 'review', 'harness escape'],
    [HELP.includes('/spaces'), 'local command list'],
    [HELP.includes('Ctrl+1..5'), 'Space shortcuts'],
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
