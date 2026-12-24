import type { ClaraThreadMode, ClaraThreadModeOption } from '@clara/api-contract'
import type { StagedMode } from '@/features/chat/composer-staging'
import { resolveDefaultModeRequest } from '@/features/agents/default-mode'

/** Plan and Act work on every harness that can plan, whatever it calls them. */
export const COMMON_MODES: readonly ClaraThreadModeOption[] = [
  { id: 'plan', label: 'Plan', kind: 'plan' },
  { id: 'act', label: 'Act', kind: 'act' },
]

/** The choice a harness option stages. Plan and Act keep their shared names. */
export function stagedModeFor(option: ClaraThreadModeOption): StagedMode {
  if (option.kind === 'plan') return { mode: 'plan', label: 'Plan' }
  if (option.kind === 'act') return { mode: 'act', label: 'Act' }
  return { optionID: option.id, label: option.label }
}

/**
 * The mode a draft takes to another harness. Plan and Act carry over; a custom
 * mode means nothing there, so that harness's default applies.
 */
export function carriedMode(
  current: ClaraThreadMode,
  staged: StagedMode | undefined,
  harnessID: string
): StagedMode | undefined {
  if (staged?.mode) return { mode: staged.mode }
  if (!staged && current.planAvailable && current.kind !== 'custom') return { mode: current.kind }
  const request = resolveDefaultModeRequest(harnessID)
  if (request.modeID) return { optionID: request.modeID }
  return request.mode ? { mode: request.mode } : undefined
}

/** The option a staged or current mode stands for in one harness's list. */
export function modeOptionID(
  options: readonly ClaraThreadModeOption[],
  staged: StagedMode | undefined,
  current?: ClaraThreadMode
): string | undefined {
  if (staged?.optionID) return staged.optionID
  if (staged?.mode) return options.find((option) => option.kind === staged.mode)?.id
  return current?.optionID
}
