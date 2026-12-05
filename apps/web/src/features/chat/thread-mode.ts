import type { ClaraThread, ClaraThreadMode } from '@clara/api-contract'

/**
 * The effective thread mode. Older adapters only report an agent name, so
 * OpenCode's plan agent still reads as Plan until every adapter is upgraded.
 */
export function threadModeOf(thread: ClaraThread | undefined): ClaraThreadMode {
  if (thread?.mode) return thread.mode
  if (thread?.agent === 'plan') {
    return { kind: 'plan', label: 'Plan', optionID: 'plan', planAvailable: true }
  }
  // An adapter that does not report a mode cannot prove it can enforce Plan.
  return { kind: 'act', label: 'Act', optionID: 'build', planAvailable: false }
}

/** The next mode Tab applies: Plan from anything else, Act from Plan. */
export function nextMode(mode: ClaraThreadMode): 'plan' | 'act' {
  return mode.kind === 'plan' ? 'act' : 'plan'
}

export function modeTooltip(mode: ClaraThreadMode, staged: boolean): string {
  const base =
    mode.kind === 'plan'
      ? 'Plan mode: the agent can inspect and propose without writing files.'
      : mode.kind === 'act'
        ? 'Act mode: the agent can change files.'
        : `${mode.label}: a harness-specific mode is active.`
  if (!mode.planAvailable) {
    return `${base} This harness does not support Plan mode, so the thread always has write access.`
  }
  const next = nextMode(mode) === 'plan' ? 'Plan' : 'Act'
  return `${base} Click to switch to ${next} now; press Tab to stage it for the next send.${
    staged ? ' A change is waiting for your next send.' : ''
  }`
}
