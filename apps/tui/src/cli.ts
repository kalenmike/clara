import type { TuiOptions } from './types.ts'

export const HELP = `Clara terminal client

Usage:
  pnpm tui -- [options]

Options:
  --pair <code>    Pair this terminal with a clara1_ code or pairing link.
  --store <path>   Device store path. Defaults to the SDK state directory.
  --ws <url>       Override the relay endpoint (ws:// or wss://).
  --demo           Render sample Clara data without connecting.
  --self-check     Run offline checks and exit.
  --help, -h       Show this help.

Keys:
  Enter            Send the message, or run the selected command.
  Ctrl+J           Insert a newline.
  Tab / Up / Down  Move through a palette.
  Esc              Close a palette, picker, or help.
  /                Commands: /spaces /projects /harness /models /agents
                   /threads /new /interrupt /permissions /help /quit
  @                Files, agents, skills, and references.
  Ctrl+1..5        Switch Space slot.
  Ctrl+O           Cycle transcript detail.
  PgUp / PgDn      Scroll the transcript.
  Ctrl+C           Interrupt a run, clear the input, or quit.`

export function parseArgs(argv: readonly string[]): TuiOptions {
  const options: TuiOptions = {
    demo: false,
    selfCheck: false,
    help: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === undefined) continue

    switch (arg) {
      case '--':
        break
      case '--pair':
        options.pair = nextValue(argv, index, arg)
        index += 1
        break
      case '--store':
        options.store = nextValue(argv, index, arg)
        index += 1
        break
      case '--ws':
        options.ws = nextValue(argv, index, arg)
        index += 1
        break
      case '--demo':
        options.demo = true
        break
      case '--self-check':
        options.selfCheck = true
        break
      case '--help':
      case '-h':
        options.help = true
        break
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (options.ws && !/^wss?:\/\//.test(options.ws)) {
    throw new Error('--ws must be a ws:// or wss:// URL.')
  }
  return options
}

function nextValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`)
  return value
}
