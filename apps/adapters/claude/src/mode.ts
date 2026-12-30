import type { ClaraThreadMode, ClaraThreadModeOption } from '@clara/api-contract'
import type { ClaudeConfig, ClaudePermissionMode } from './config.ts'

export const MODE_LABELS: Record<ClaudePermissionMode, string> = {
  default: 'Default',
  acceptEdits: 'Accept Edits',
  plan: 'Plan',
  bypassPermissions: 'Bypass Permissions',
  dontAsk: "Don't Ask",
  auto: 'Auto',
}

/**
 * The write mode Act returns to. Without a configured write mode, Act runs
 * Claude Code's auto mode so routine tool calls do not each need an approval.
 * A configured plan start is not a write mode.
 */
export function actPermissionMode(config: ClaudeConfig): ClaudePermissionMode {
  const configured = config.permissionMode
  return configured && configured !== 'plan' ? configured : 'auto'
}

export function modeOptionsFor(config: ClaudeConfig): ClaraThreadModeOption[] {
  const act = actPermissionMode(config)
  const allowBypass =
    config.allowDangerouslySkipPermissions || config.permissionMode === 'bypassPermissions'
  const custom: ClaudePermissionMode[] = [
    'default',
    'acceptEdits',
    'auto',
    'dontAsk',
    ...(allowBypass ? (['bypassPermissions'] as const) : []),
  ]
  return [
    { id: 'plan', label: 'Plan', kind: 'plan' },
    { id: act, label: 'Act', kind: 'act' },
    ...custom
      .filter((mode) => mode !== act)
      .map((mode) => ({
        id: mode,
        label: MODE_LABELS[mode],
        kind: 'custom' as const,
      })),
  ]
}

export function threadModeFor(
  mode: ClaudePermissionMode | undefined,
  config: ClaudeConfig
): ClaraThreadMode {
  const current = mode ?? config.permissionMode ?? actPermissionMode(config)
  if (current === 'plan') {
    return { kind: 'plan', label: 'Plan', optionID: 'plan', planAvailable: true }
  }
  const act = actPermissionMode(config)
  if (current === act) {
    return { kind: 'act', label: 'Act', optionID: act, planAvailable: true }
  }
  return {
    kind: 'custom',
    label: MODE_LABELS[current],
    optionID: current,
    planAvailable: true,
  }
}

/**
 * Resolve a requested Clara mode. An unavailable custom mode falls back to Plan
 * as the last-used default, then Act when the harness cannot plan.
 */
export function permissionModeFor(
  input: { mode?: 'plan' | 'act'; optionID?: string },
  config: ClaudeConfig
): ClaudePermissionMode {
  const options = modeOptionsFor(config)
  if (input.optionID && options.some((option) => option.id === input.optionID)) {
    return input.optionID as ClaudePermissionMode
  }
  if (input.mode === 'act') return actPermissionMode(config)
  if (input.mode === 'plan') return 'plan'
  return input.optionID ? 'plan' : actPermissionMode(config)
}
