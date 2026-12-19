import type { RunningMachineScope, RunningView } from './running-tools'

export function runningPageDescription(view: RunningView, scope: RunningMachineScope): string {
  const kind =
    view === 'commands'
      ? 'Live commands'
      : view === 'tools'
        ? 'Live commands and tool calls'
        : 'Running Threads'
  return `${kind} on ${runningScopeLocation(scope)} in your pinned Spaces.`
}

function runningScopeLocation(scope: RunningMachineScope): string {
  if (scope === 'local') return 'this machine'
  if (scope === 'remote') return 'remote devices'
  return 'this machine and remote devices'
}

export function runningEmptyCopy(
  view: RunningView,
  scope: RunningMachineScope,
  hasHiddenTools: boolean
): { title: string; description: string } {
  const location = runningScopeLocation(scope)
  if (view === 'threads') {
    return {
      title: 'No Threads are running',
      description: `Running Threads, including subagents, appear here while they work on ${location} in your pinned Spaces.`,
    }
  }
  if (view === 'tools') {
    return {
      title: 'Nothing is running',
      description: `Commands and tool calls appear here while they run on ${location} in your pinned Spaces.`,
    }
  }
  if (hasHiddenTools) {
    return {
      title: 'No commands are running',
      description: `Other tools are active on ${location} in your pinned Spaces.`,
    }
  }
  return {
    title: 'Nothing is running',
    description: `Commands appear here while they run on ${location} in your pinned Spaces.`,
  }
}

export function runningNoDevicesCopy(scope: Exclude<RunningMachineScope, 'local'>): {
  title: string
  description: string
} {
  if (scope === 'remote') {
    return {
      title: 'No online remote devices',
      description:
        'No adapters on other machines are online in your pinned Spaces. Remote devices appear here when they connect.',
    }
  }
  return {
    title: 'No online devices',
    description:
      'No adapters are online in your pinned Spaces. Devices appear here when they connect.',
  }
}

export function runningLoadingLabel(
  view: RunningView,
  scope: RunningMachineScope,
  checkingLocal: boolean
): string {
  if (checkingLocal) return 'Checking this machine…'
  const subject =
    view === 'commands'
      ? 'running commands'
      : view === 'tools'
        ? 'running commands and tool calls'
        : 'running Threads'
  return `Loading ${subject} on ${runningScopeLocation(scope)}…`
}

export function runningErrorTitle(view: RunningView, scope: RunningMachineScope): string {
  const subject =
    view === 'commands'
      ? 'running commands'
      : view === 'tools'
        ? 'running tools'
        : 'running Threads'
  return `Could not load ${subject} on ${runningScopeLocation(scope)}`
}

export function runningRefreshErrorText(view: RunningView): string {
  const subject =
    view === 'commands'
      ? 'running commands'
      : view === 'tools'
        ? 'running tools'
        : 'running Threads'
  return `Could not refresh ${subject}. Showing the last result.`
}

export function runningPartialHarnessWarning(view: RunningView, labels: readonly string[]): string {
  const subject =
    view === 'commands'
      ? 'running commands'
      : view === 'tools'
        ? 'running tools'
        : 'running Threads'
  return `Some ${subject} could not be refreshed: ${labels.join(', ')}. Live events still apply; rows from these harnesses may be incomplete.`
}
