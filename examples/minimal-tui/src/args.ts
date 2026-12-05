export type CliOptions = {
  pair?: string
  store?: string
  ws?: string
  space?: string
  project?: string
  session?: string
  newSession: boolean
  selfCheck: boolean
  help: boolean
}

export const HELP = `Clara minimal terminal client

Usage:
  pnpm --filter @clara/example-minimal-tui start -- [options]

Options:
  --pair <code>     Pair a new device with a clara1_ code or link.
  --store <path>    Device store path. Defaults to the SDK state directory.
  --ws <url>        Override the relay endpoint (ws:// or wss://).
  --space <id>      Select a Space instead of the first one with a location.
  --project <id>    Select a Project inside the Space.
  --session <id>    Open an existing session instead of the most recent.
  --new             Create a new session.
  --self-check      Run the offline pairing/self-check and exit.
  --help, -h        Show this help.

In the session:
  <text>            Send a prompt.
  /help             Show the command list.
  /interrupt        Interrupt the active run.
  /pending          List pending permission requests.
  /allow <id>       Allow a permission once.
  /always <id>      Always allow a permission.
  /reject <id>      Reject a permission.
  /exit             Disconnect and quit.
  Ctrl+C            Interrupt a busy session and quit; a second press forces an immediate exit.`

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    newSession: false,
    selfCheck: false,
    help: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === undefined) continue

    switch (arg) {
      case '--':
        // pnpm passes the separator through to the script; it is not an option.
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
      case '--space':
        options.space = nextValue(argv, index, arg)
        index += 1
        break
      case '--project':
        options.project = nextValue(argv, index, arg)
        index += 1
        break
      case '--session':
        options.session = nextValue(argv, index, arg)
        index += 1
        break
      case '--new':
        options.newSession = true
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
