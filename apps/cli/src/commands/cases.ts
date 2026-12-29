import { requireHubClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import { parseControlArgs, printJson, requireNoPositionals } from './control-args.ts'

const HELP = `${bold('Clara cases')}

Manage thread-scoped credentials that let an agent read and log to the open Cases
containing one thread. The token is printed once; store it in the agent's MCP
configuration as CLARA_CASE_TOKEN.

Usage:
  clara cases agent-token create --harness <id> --thread <id> --name <name> [--json]
  clara cases agent-token revoke <tokenID> [--json]

Options:
  --harness <id>  owning harness for the thread
  --thread <id>   thread whose Cases the agent may access
  --name <name>   author name shown on entries written by the agent
  --json          machine-readable output`

export function renderCasesHelp(): string {
  return HELP
}

export async function runCasesCommand(args: readonly string[]): Promise<number> {
  const [first, ...tail] = args
  if (first === 'help' || first === '--help' || first === '-h') {
    console.log(HELP)
    return 0
  }
  if (first !== 'agent-token') {
    throw new Error(`unknown cases command: ${first ?? ''} (try \`clara cases --help\`)`)
  }
  const [action, ...rest] = tail
  if (action === 'create') return createToken(rest)
  if (action === 'revoke') return revokeToken(rest)
  throw new Error(`unknown cases agent-token command: ${action ?? ''}`)
}

async function createToken(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, {
    booleans: ['json'],
    values: ['harness', 'thread', 'name'],
  })
  requireNoPositionals(parsed, 'cases agent-token create')
  const harnessID = parsed.options.get('harness')?.trim()
  const threadID = parsed.options.get('thread')?.trim()
  const name = parsed.options.get('name')?.trim()
  if (!harnessID || !threadID || !name) {
    throw new Error(
      'usage: clara cases agent-token create --harness <id> --thread <id> --name <name>'
    )
  }
  const { client } = requireHubClient()
  const result = await client.cases.createAgentToken({ harnessID, threadID, name })
  if (parsed.flags.has('json')) printJson(result)
  else {
    console.log(`Agent token: ${result.id}`)
    console.log(result.token)
    console.log('Store this now; it cannot be shown again.')
  }
  return 0
}

async function revokeToken(args: readonly string[]): Promise<number> {
  const parsed = parseControlArgs(args, { booleans: ['json'] })
  const tokenID = parsed.positionals[0]
  if (!tokenID || parsed.positionals.length > 1) {
    throw new Error('usage: clara cases agent-token revoke <tokenID> [--json]')
  }
  const { client } = requireHubClient()
  await client.cases.revokeAgentToken({ tokenID })
  if (parsed.flags.has('json')) printJson({ revoked: tokenID })
  else console.log(`Revoked agent token ${tokenID}.`)
  return 0
}
