import type { WakeCapabilities, WakeThreshold } from './provider'
import type { WakeSettings } from './wake-settings'

export type WakeSelection = {
  model: string
  threshold: number
  /** The saved model is missing or no longer offered, so the default is used. */
  modelFallback: boolean
  /** The saved threshold was outside the backend's range and was clamped. */
  thresholdAdjusted: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function normalizeWakeThreshold(
  threshold: WakeThreshold,
  saved: number | null | undefined
): { value: number; adjusted: boolean } {
  const min = Math.min(threshold.min, threshold.max)
  const max = Math.max(threshold.min, threshold.max)
  const fallback = clamp(threshold.default, min, max)
  if (typeof saved !== 'number' || !Number.isFinite(saved)) {
    return { value: fallback, adjusted: false }
  }
  const value = clamp(saved, min, max)
  return { value, adjusted: value !== saved }
}

export function resolveWakeSelection(
  settings: WakeSettings,
  capabilities: WakeCapabilities
): WakeSelection {
  const modelIDs = new Set(capabilities.models.map((model) => model.id))
  const savedModel = settings.model.trim()
  const savedValid = savedModel !== '' && modelIDs.has(savedModel)
  const defaultModel =
    capabilities.default && modelIDs.has(capabilities.default)
      ? capabilities.default
      : capabilities.models[0]?.id
  const model = savedValid ? savedModel : (defaultModel ?? '')
  const { value: threshold, adjusted: thresholdAdjusted } = normalizeWakeThreshold(
    capabilities.threshold,
    settings.threshold
  )
  return {
    model,
    threshold,
    modelFallback: savedModel !== '' && !savedValid && model !== '',
    thresholdAdjusted,
  }
}
