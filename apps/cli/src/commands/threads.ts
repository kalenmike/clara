import { requireHubClient } from '../hub/api.ts'
import { bold } from '../ui/color.ts'
import { renderTable } from '../ui/table.ts'
import {
  intOption,
  option,
  parseControlArgs,
  printJson,
  requireNoPositionals,
} from './control-args.ts'

const HELP = `${bold('Clara threads')}

Show a read-only cross-harness thread monitor snapshot.

Usage:
  clara threads [--harness <id>] [--running] [--archived] [--search <query>]
                [--limit <n>] [--json]

Options:
  --harness <id>  narrow to one paired harness
  --running       show only running threads
  --archived      include archived threads
  --search <text> filter by title or context
  --limit <n>     maximum threads per harness (1-500)
  --json          machine-readable output`

export function renderThreadsHelp(): string {
  return HELP
}

export async function runThreadsCommand(args: readonly string[]): Promise<number> {
  const [first] = args
  if (first === 'help' || first === '--help' || first === '-h') {
    console.log(HELP)
    return 0
  }
  const parsed = parseControlArgs(args, {
    booleans: ['running', 'archived', 'json'],
    values: ['harness', 'search', 'limit'],
  })
  requireNoPositionals(parsed, 'threads')
  const limit = intOption(parsed, 'limit')
  if (limit !== undefined && (limit < 1 || limit > 500)) {
    throw new Error('--limit must be between 1 and 500')
  }
  const harnessID = option(parsed, 'harness')
  const search = option(parsed, 'search')
  const { client } = requireHubClient()
  const result = await client.thread.monitor({
    ...(harnessID ? { harnessID } : {}),
    ...(parsed.flags.has('running') ? { running: true } : {}),
    ...(parsed.flags.has('archived') ? { archived: true } : {}),
    ...(search ? { q: search } : {}),
    ...(limit !== undefined ? { limit } : {}),
  })
  if (parsed.flags.has('json')) {
    printJson(result)
    return 0
  }
  for (const harness of result.harnesses) {
    console.log(
      `${harness.label} (${harness.kind}): ${harness.ok ? 'ok' : (harness.code ?? 'failed')}, ${harness.runningCount} running / ${harness.threadCount} thread(s)`
    )
  }
  if (result.threads.length === 0) {
    console.log('No threads matched.')
    return 0
  }
  console.log('')
  console.log(
    renderTable(result.threads.slice(0, limit ?? 50), [
      { header: 'STATE', value: (thread) => thread.state },
      { header: 'HARNESS', value: (thread) => thread.harnessLabel },
      { header: 'TITLE', value: (thread) => thread.title ?? thread.id },
      { header: 'DIRECTORY', value: (thread) => thread.directory },
      { header: 'ID', value: (thread) => thread.id },
    ])
  )
  if (result.truncated)
    console.log('Some harnesses returned more threads than the requested limit.')
  return 0
}
