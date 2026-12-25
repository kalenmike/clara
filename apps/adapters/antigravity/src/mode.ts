import type { ClaraThreadMode, ClaraThreadModeOption } from '@clara/api-contract'
import type { AcpConfigOption } from './acp/types.ts'

const LABELS: Record<string, string> = {
  default: 'Default',
  'accept-edits': 'Accept Edits',
  auto: 'Auto',
  plan: 'Plan',
}

/** The modes `agy` 1.6 offers, used until a session reports its own list. */
const DEFAULT_MODES = ['default', 'accept-edits', 'auto', 'plan']

export function modeIDs(options: AcpConfigOption[] | undefined): string[] {
  const values = options
    ?.find((option) => option.id === 'mode')
    ?.options?.map((option) => option.value)
  return values && values.length > 0 ? values : DEFAULT_MODES
}

/**
 * The write mode Act stands for. Auto approves workspace edits and runs
 * commands sandboxed; accounts without it fall back to accepting edits.
 */
export function actMode(modes: readonly string[]): string {
  return ['auto', 'accept-edits'].find((mode) => modes.includes(mode)) ?? 'default'
}

export function modeOptions(modes: readonly string[]): ClaraThreadModeOption[] {
  const act = actMode(modes)
  return [
    ...(modes.includes('plan') ? [{ id: 'plan', label: 'Plan', kind: 'plan' as const }] : []),
    { id: act, label: 'Act', kind: 'act' },
    ...modes
      .filter((mode) => mode !== 'plan' && mode !== act)
      .map((mode) => ({ id: mode, label: LABELS[mode] ?? mode, kind: 'custom' as const })),
  ]
}

export function threadMode(mode: string | undefined, modes: readonly string[]): ClaraThreadMode {
  const act = actMode(modes)
  const current = mode && modes.includes(mode) ? mode : act
  const planAvailable = modes.includes('plan')
  if (current === 'plan') return { kind: 'plan', label: 'Plan', optionID: 'plan', planAvailable }
  if (current === act) return { kind: 'act', label: 'Act', optionID: act, planAvailable }
  return { kind: 'custom', label: LABELS[current] ?? current, optionID: current, planAvailable }
}

export function requestedMode(
  input: { mode?: 'plan' | 'act'; optionID?: string },
  modes: readonly string[]
): string {
  if (input.optionID && modes.includes(input.optionID)) return input.optionID
  if (input.mode === 'act') return actMode(modes)
  if ((input.mode === 'plan' || input.optionID) && modes.includes('plan')) return 'plan'
  return actMode(modes)
}
