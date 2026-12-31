import { confirm } from '../ui/prompt.ts'
import type { UpgradeCheck } from './types.ts'
import { componentLabel } from './types.ts'

/** The exact command a user runs to replace an older registry candidate. */
export function downgradeCommand(prefix = 'clara upgrade', registryId?: string): string {
  return `${prefix} --allow-downgrade${registryId ? ` --registry ${registryId}` : ''}`
}

/** Explain one installed-versus-active drift with its replacement command. */
export function downgradeDetail(
  entry: Pick<UpgradeCheck, 'kind' | 'name' | 'installed' | 'latest' | 'source'>,
  command: string
): string {
  const source = entry.source ? ` from ${entry.source}` : ''
  return (
    `${componentLabel(entry)} is installed at ${entry.installed}, but the active registry latest ` +
    `is ${entry.latest ?? 'unknown'}${source}. Run \`${command}\` to replace it.`
  )
}

export type DowngradeDecision =
  { confirmed: true } | { confirmed: false; error: string } | { confirmed: false; cancelled: true }

/** Explain a downgrade and only proceed with a TTY confirmation or explicit --yes. */
export async function confirmDowngrade(options: {
  json: boolean
  yes: boolean
  explanation: readonly string[]
  prompt: string
}): Promise<DowngradeDecision> {
  if (!options.json) for (const line of options.explanation) console.log(line)
  if (options.yes) return { confirmed: true }
  if (options.json || !process.stdin.isTTY || !process.stdout.isTTY) {
    return {
      confirmed: false,
      error: 'Downgrading requires confirmation. Re-run with --allow-downgrade --yes.',
    }
  }
  const ok = await confirm(options.prompt, false)
  if (!ok) return { confirmed: false, cancelled: true }
  return { confirmed: true }
}
