import type { TuiOptions } from './types.ts'

export const HELP = `Clara terminal client

Usage:
  clara-tui [options]
  pnpm tui -- [options]

Options:
  --pair <code>    Pair this terminal with a clara1_ code or pairing link.
  --store <path>   Device store path. Defaults to the SDK state directory.
  --ws <url>       Override the relay endpoint (ws:// or wss://).
  --self-check     Run offline checks and exit.
  --version, -v    Print the terminal client version and exit.
  --help, -h       Show this help.

Keys:
  Enter            Send the message, submit a question, or run the selected command.
  Ctrl+J           Insert a newline.
  Up/Down, Space   Choose and toggle options while a question is waiting.
  Alt+1..5         Switch Space slot.
  Ctrl+Left/Right  Cycle through filled Space slots.
  Alt+H            Show or hide keys and commands.
  Tab / Up / Down  Move through a palette.
  Esc              Close a palette, picker, or help; skip a question; return to newest.
  /                Commands: /spaces /projects /harness /models /agents
                   /threads /new /interrupt /permissions /help /quit
  @                Files, agents, skills, and references.
  Ctrl+O           Cycle transcript detail.
  PgUp / PgDn      Page the transcript.
  Shift+Up/Down    Scroll one line.
  Ctrl+U / Ctrl+D  Scroll half a page.
  Ctrl+Home/End    Jump to the oldest line or newest tail.
  Mouse wheel      Scroll three lines (CLARA_TUI_MOUSE=0 disables).
  Ctrl+C           Interrupt a run, clear the input, or quit.`

export function parseArgs(argv: readonly string[]): TuiOptions {
  const options: TuiOptions = {
    selfCheck: false,
    version: false,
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
      case '--self-check':
        options.selfCheck = true
        break
      case '--version':
      case '-v':
        options.version = true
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
