import type {
  ClaraActivityHarness,
  ClaraActivityThread,
  ClaraTokenUsage,
} from '@clara/api-contract'

export type ActivityHarnessGroup = {
  harness: ClaraActivityHarness
  threads: ClaraActivityThread[]
}

export type ActivityTotals = {
  threads: number
  harnesses: number
  inbox: number
  outbox: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  tokens: number
  cost: number
}

export function groupActivityThreads(
  data: readonly ClaraActivityThread[],
  harnesses: readonly ClaraActivityHarness[]
): { groups: ActivityHarnessGroup[]; idle: ClaraActivityHarness[] } {
  const byHarness = new Map<string, ClaraActivityThread[]>()
  for (const item of data) {
    const current = byHarness.get(item.harnessID) ?? []
    current.push(item)
    byHarness.set(item.harnessID, current)
  }

  const ordered = [...harnesses].sort(
    (left, right) =>
      left.createdAt - right.createdAt || left.harnessID.localeCompare(right.harnessID)
  )
  const groups = ordered.flatMap((harness): ActivityHarnessGroup[] => {
    const threads = byHarness.get(harness.harnessID)
    if (!threads || threads.length === 0) return []
    return [{ harness, threads: [...threads].sort(compareActivityThreads) }]
  })

  return {
    groups,
    idle: ordered.filter((harness) => !byHarness.has(harness.harnessID)),
  }
}

export function sumActivityUsage(data: readonly ClaraActivityThread[]): ActivityTotals {
  const totals: ActivityTotals = {
    threads: data.length,
    harnesses: new Set(data.map((item) => item.harnessID)).size,
    inbox: 0,
    outbox: 0,
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    tokens: 0,
    cost: 0,
  }

  for (const item of data) {
    if (item.mailbox === 'inbox') totals.inbox += 1
    else totals.outbox += 1
    addTokens(totals, item.thread.tokens)
    totals.cost += item.thread.cost
  }
  totals.tokens =
    totals.input + totals.output + totals.reasoning + totals.cacheRead + totals.cacheWrite
  return totals
}

export function activityThreadPath(
  item: ClaraActivityThread,
  harness: ClaraActivityHarness | undefined
): string | null {
  const spaceID = item.thread.spaceID
  if (!harness || !spaceID) return null
  return `/s/${spaceID}/t/${item.thread.id}`
}

/** Cards keep their position: oldest first, then new threads append. */
function compareActivityThreads(left: ClaraActivityThread, right: ClaraActivityThread): number {
  return (
    left.thread.time.created - right.thread.time.created ||
    left.thread.id.localeCompare(right.thread.id)
  )
}

function addTokens(totals: ActivityTotals, tokens: ClaraTokenUsage | undefined) {
  if (!tokens) return
  totals.input += tokens.input
  totals.output += tokens.output
  totals.reasoning += tokens.reasoning
  totals.cacheRead += tokens.cache.read
  totals.cacheWrite += tokens.cache.write
}
