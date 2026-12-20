import { confirm } from '../ui/prompt.ts'

export type ControlArgs = {
  flags: Set<string>
  options: Map<string, string>
  positionals: string[]
}

export type ControlArgSpec = {
  booleans?: readonly string[]
  values?: readonly string[]
}

/** Strict option parser for hub control commands: unknown flags are errors. */
export function parseControlArgs(args: readonly string[], spec: ControlArgSpec): ControlArgs {
  const booleans = new Set(spec.booleans ?? [])
  const values = new Set(spec.values ?? [])
  const flags = new Set<string>()
  const options = new Map<string, string>()
  const positionals: string[] = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }
    const raw = arg.slice(2)
    const separator = raw.indexOf('=')
    const name = separator < 0 ? raw : raw.slice(0, separator)
    const inline = separator < 0 ? undefined : raw.slice(separator + 1)
    if (booleans.has(name)) {
      if (inline !== undefined) throw new Error(`--${name} does not take a value`)
      flags.add(name)
      continue
    }
    if (values.has(name)) {
      const value = inline ?? args[++index]
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`--${name} needs a value`)
      }
      options.set(name, value)
      continue
    }
    throw new Error(`unknown option: --${name}`)
  }
  return { flags, options, positionals }
}

export function option(args: ControlArgs, name: string): string | undefined {
  return args.options.get(name)
}

export function intOption(args: ControlArgs, name: string): number | undefined {
  const raw = option(args, name)
  if (raw === undefined) return undefined
  if (!/^\d+$/.test(raw)) throw new Error(`--${name} must be a whole number`)
  const value = Number(raw)
  if (!Number.isSafeInteger(value)) throw new Error(`--${name} is too large`)
  return value
}

export function requireNoPositionals(args: ControlArgs, command: string): void {
  if (args.positionals.length > 0) {
    throw new Error(`${command} does not accept targets: ${args.positionals[0]}`)
  }
}

export async function confirmDestructive(yes: boolean, question: string): Promise<void> {
  if (yes) return
  if (!(await confirm(question, false))) throw new Error('Cancelled.')
}

export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2))
}

export function parseOnOff(value: string, label: string): boolean {
  if (value === 'on' || value === 'true') return true
  if (value === 'off' || value === 'false') return false
  throw new Error(`${label} must be on or off`)
}
