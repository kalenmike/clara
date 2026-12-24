import type { ClaraPlanUsage, ClaraPlanUsageWindow } from '@clara/api-contract'

const GO_WINDOWS = [
  ['rolling', 'Rolling limit'],
  ['weekly', 'Weekly limit'],
  ['monthly', 'Monthly limit'],
] as const

/**
 * Map OpenCode's experimental usage limits to the OpenCode Go plan. Null means
 * the location has no readable Go allowance. Console budgets are ignored.
 */
export function toGoPlanUsage(response: unknown): ClaraPlanUsage | null {
  if (!isRecord(response) || !isRecord(response.data) || !isRecord(response.data.go)) return null
  const go = response.data.go
  const windows = GO_WINDOWS.flatMap(([id, label]): ClaraPlanUsageWindow[] => {
    const window = go[id]
    if (!isRecord(window)) return []
    const { percent, resetsAt, limited } = window
    if (typeof percent !== 'number' || !Number.isFinite(percent)) return []
    return [
      {
        id,
        label,
        usedPercent: Math.min(100, Math.max(0, percent)),
        ...(typeof resetsAt === 'number' && Number.isFinite(resetsAt) ? { resetsAt } : {}),
        ...(limited === true ? { limited: true } : {}),
      },
    ]
  })
  return windows.length > 0 ? { providerID: 'opencode-go', plan: 'OpenCode Go', windows } : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
