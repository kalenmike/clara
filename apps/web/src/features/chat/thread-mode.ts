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

function modeDescription(mode: ClaraThreadMode): string {
  return mode.kind === 'plan'
    ? 'Plan mode: the agent can inspect and propose without writing files.'
    : mode.kind === 'act'
      ? 'Act mode: the agent can change files.'
      : `${mode.label}: a harness-specific mode is active.`
}

function unavailable(mode: ClaraThreadMode, base: string): string | undefined {
  return mode.planAvailable
    ? undefined
    : `${base} This harness does not support Plan mode, so the thread always has write access.`
}

/** The status line changes the thread immediately; Tab is not part of it. */
export function modeQuickTooltip(mode: ClaraThreadMode): string {
  const base = modeDescription(mode)
  const blocked = unavailable(mode, base)
  if (blocked) return blocked
  const next = nextMode(mode) === 'plan' ? 'Plan' : 'Act'
  return `${base} Click to switch to ${next} now.`
}

/** The composer stages the next send; Tab works only inside the composer. */
export function modePillTooltip(mode: ClaraThreadMode, staged: boolean): string {
  const base = modeDescription(mode)
  const blocked = unavailable(mode, base)
  if (blocked) return blocked
  const next = nextMode(mode) === 'plan' ? 'Plan' : 'Act'
  return `${base} Click or press Tab in the composer to stage ${next} for the next send.${
    staged ? ' A change is waiting for your next send.' : ''
  }`
}

/** The label the composer pill shows for the staged or current mode. */
export function modePillLabel(mode: ClaraThreadMode, staged: StagedModeLike | undefined): string {
  if (!staged) return mode.label
  if (staged.mode === 'plan') return 'Plan'
  if (staged.mode === 'act') return 'Act'
  if (staged.label) return staged.label
  if (staged.optionID && staged.optionID === mode.optionID) return mode.label
  return staged.optionID ?? mode.label
}

type StagedModeLike = {
  mode?: 'plan' | 'act'
  optionID?: string
  label?: string
}

/** True when the staged choice differs from the mode already on the thread. */
export function modeIsStaged(mode: ClaraThreadMode, staged: StagedModeLike | undefined): boolean {
  if (!staged) return false
  if (staged.optionID) return mode.optionID !== staged.optionID
  if (staged.mode) return mode.kind !== staged.mode
  return false
}

/** The icon family for a staged or current mode. */
export function modeKind(
  mode: ClaraThreadMode,
  staged: StagedModeLike | undefined
): ClaraThreadMode['kind'] {
  if (staged?.mode) return staged.mode
  if (staged?.optionID) return 'custom'
  return mode.kind
}
