import type {
  ClaraRunningHarness,
  ClaraRunningTool,
  ClaraRunningToolsResponse,
} from '@clara/api-contract'

export type RunningToolsSelection = {
  /** Restrict to one Space; omit to keep every Space in the response. */
  spaceID?: string
  /** Keep non-shell tool calls as well as commands. */
  includeTools: boolean
}

type RunningProjectGroup = {
  projectID: string
  items: ClaraRunningTool[]
}

export type RunningSpaceGroup = {
  spaceID: string
  projects: RunningProjectGroup[]
}

/**
 * The count behind the sidebar badge: confirmed shell commands that are
 * actually running. Other tools, approvals, and last-known rows from an offline
 * harness do not consume a slot.
 */
export function countRunningCommands(response: ClaraRunningToolsResponse | undefined): number {
  if (!response) return 0
  const live = confirmedHarnessIDs(response.harnesses)
  return response.data.filter(
    (tool) => tool.kind === 'command' && tool.status !== 'waiting' && live.has(tool.harnessID)
  ).length
}

export function selectRunningTools(
  data: readonly ClaraRunningTool[],
  selection: RunningToolsSelection
): { active: ClaraRunningTool[]; waiting: ClaraRunningTool[] } {
  const active: ClaraRunningTool[] = []
  const waiting: ClaraRunningTool[] = []
  for (const tool of data) {
    if (selection.spaceID && tool.thread.spaceID !== selection.spaceID) continue
    if (!selection.includeTools && tool.kind !== 'command') continue
    if (tool.status === 'waiting') waiting.push(tool)
    else active.push(tool)
  }
  active.sort(compareTools)
  waiting.sort((left, right) => left.startedAt - right.startedAt || left.id.localeCompare(right.id))
  return { active, waiting }
}

export function groupRunningTools(
  tools: readonly ClaraRunningTool[],
  spaceOrder: readonly string[] = []
): RunningSpaceGroup[] {
  const spaces = new Map<string, Map<string, ClaraRunningTool[]>>()
  for (const tool of tools) {
    const spaceID = tool.thread.spaceID ?? 'unassigned'
    const projectID = tool.thread.projectID ?? 'unassigned'
    let projects = spaces.get(spaceID)
    if (!projects) {
      projects = new Map()
      spaces.set(spaceID, projects)
    }
    const items = projects.get(projectID)
    if (items) items.push(tool)
    else projects.set(projectID, [tool])
  }

  const order = new Map(spaceOrder.map((spaceID, index) => [spaceID, index]))
  return [...spaces]
    .sort(
      ([left], [right]) =>
        (order.get(left) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(right) ?? Number.MAX_SAFE_INTEGER) || left.localeCompare(right)
    )
    .map(([spaceID, projects]) => ({
      spaceID,
      projects: [...projects].map(([projectID, items]) => ({ projectID, items })),
    }))
}

export function runningToolStatusLabel(tool: ClaraRunningTool, live: boolean): string {
  if (tool.status === 'waiting') {
    return live ? 'Waiting for approval' : 'Waiting for approval · last known'
  }
  if (!live) return 'Last known running'
  return tool.status === 'starting' ? 'Starting' : 'Running'
}

export function runningThreadPath(tool: ClaraRunningTool): string | null {
  const spaceID = tool.thread.spaceID
  if (!spaceID) return null
  return `/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(tool.thread.id)}`
}

export function harnessLabel(harnesses: readonly ClaraRunningHarness[], harnessID: string): string {
  const harness = harnesses.find((item) => item.harnessID === harnessID)
  if (!harness) return harnessID
  return harness.host ? `${harness.label} · ${harness.host}` : harness.label
}

/** Harnesses whose snapshot succeeded, so their rows are confirmed live. */
export function confirmedHarnessIDs(harnesses: readonly ClaraRunningHarness[]): Set<string> {
  return new Set(harnesses.filter((item) => item.online && item.ok).map((item) => item.harnessID))
}

function compareTools(left: ClaraRunningTool, right: ClaraRunningTool): number {
  return (
    Number(right.kind === 'command') - Number(left.kind === 'command') ||
    left.startedAt - right.startedAt ||
    left.id.localeCompare(right.id)
  )
}
