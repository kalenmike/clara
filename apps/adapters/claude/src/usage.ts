import type { ClaraPlanUsage, ClaraPlanUsageWindow } from '@clara/api-contract'

/**
 * Map the Agent SDK's experimental `/usage` response to Clara's plan usage.
 * The SDK marks the shape as unstable, so nothing here trusts its types:
 * unreadable windows are dropped, and null means there is nothing to show.
 */
export function toClaudePlanUsage(response: unknown, providerID: string): ClaraPlanUsage | null {
  if (!isRecord(response) || !isRecord(response.rate_limits)) return null
  const limits = response.rate_limits
  const scoped = Array.isArray(limits.model_scoped) ? limits.model_scoped : []
  const windows = [
    toWindow('five_hour', '5-hour limit', limits.five_hour),
    toWindow('seven_day', 'Weekly limit', limits.seven_day),
    ...(scoped.length > 0
      ? scoped.map((entry: unknown) => {
          const name = isRecord(entry) ? text(entry.display_name) : undefined
          return name ? toWindow(`model:${name}`, `Weekly · ${name}`, entry) : undefined
        })
      : [
          toWindow('seven_day_opus', 'Weekly · Opus', limits.seven_day_opus),
          toWindow('seven_day_sonnet', 'Weekly · Sonnet', limits.seven_day_sonnet),
        ]),
  ].filter((window) => window !== undefined)
  if (windows.length === 0) return null

  const tier = text(response.subscription_type)
  return {
    providerID,
    plan: tier ? `Claude ${tier.charAt(0).toUpperCase()}${tier.slice(1)}` : 'Claude',
    windows,
  }
}

function toWindow(id: string, label: string, value: unknown): ClaraPlanUsageWindow | undefined {
  if (!isRecord(value)) return undefined
  const used = value.utilization
  if (typeof used !== 'number' || !Number.isFinite(used)) return undefined
  const resetsAt = typeof value.resets_at === 'string' ? Date.parse(value.resets_at) : NaN
  return {
    id,
    label,
    usedPercent: Math.min(100, Math.max(0, used)),
    ...(Number.isFinite(resetsAt) ? { resetsAt } : {}),
    ...(used >= 100 ? { limited: true } : {}),
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
