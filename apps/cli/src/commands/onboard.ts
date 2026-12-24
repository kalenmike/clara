import { resolvePaths } from '../paths.ts'
import {
  OnboardError,
  onboardClaim,
  onboardStart,
  onboardStatus,
  type OnboardCredentials,
} from '../setup/onboard.ts'
import { readStdin } from '../ui/prompt.ts'
import { parseFlags } from './flags.ts'

/**
 * The machine interface client apps use for first-run setup. It is a command of
 * its own, not a `clara setup` flag, so an older CLI rejects it instead of
 * ignoring the flag and running setup. Every answer is one JSON line.
 */
export async function runOnboardCommand(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const context = { paths: resolvePaths() }
  try {
    const action = parsed.positionals[0]
    let result: unknown
    if (action === 'status') result = await onboardStatus(context)
    else if (action === 'start') result = await onboardStart(context)
    else if (action === 'claim') {
      result = await onboardClaim(parseCredentials(await readStdin()), {
        ...context,
        installService: !parsed.flags.has('no-service'),
      })
    } else throw new OnboardError('invalid_action', 'Use `clara onboard status|start|claim`.')
    console.log(JSON.stringify(result))
    return 0
  } catch (cause) {
    const code = cause instanceof OnboardError ? cause.code : 'onboard_failed'
    const message = cause instanceof Error ? cause.message : String(cause)
    console.log(JSON.stringify({ error: { code, message } }))
    return 1
  }
}

/** Credentials arrive on stdin, so they never appear in a process list. */
export function parseCredentials(text: string): OnboardCredentials {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    // The parser's own message can quote the password.
    throw new OnboardError('invalid_input', 'Send the username and password as JSON on stdin.')
  }
  const { username, password, token } = (value ?? {}) as Record<string, unknown>
  if (
    typeof username !== 'string' ||
    !username.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    throw new OnboardError('invalid_input', 'A username and password are required.')
  }
  return {
    username: username.trim(),
    password,
    ...(typeof token === 'string' && token.trim() ? { token: token.trim() } : {}),
  }
}
