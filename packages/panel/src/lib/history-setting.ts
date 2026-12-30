import { useState } from 'react'
import type { PanelControls } from '@clara/shared-types'
import { getPanelHubClient } from './hub-api.ts'

/** Agreed panel shape for the hub-wide retained-history setting. */
export type PanelHistorySetting = {
  enabled: boolean
}

/** Scheduled archive-sealing and retention policy for saved history. */
export type PanelHistoryPolicy = {
  archiveSealDays: number
  retentionDays: number
}

type ControlsWithHistory = PanelControls & { history?: unknown }

function historyRecord(controls: PanelControls): Record<string, unknown> | undefined {
  const history = (controls as ControlsWithHistory).history
  return history && typeof history === 'object' && !Array.isArray(history)
    ? (history as Record<string, unknown>)
    : undefined
}

function nonNegativeInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback
}

/**
 * Read the retained-history setting from the snapshot. Hubs that predate the
 * setting report no field, which reads as off so capture stays opt-in.
 */
export function readHistorySetting(controls: PanelControls): PanelHistorySetting {
  const enabled = historyRecord(controls)?.enabled
  return { enabled: enabled === true }
}

/** Read the archive-sealing and retention ages with their safe defaults. */
export function readHistoryPolicy(controls: PanelControls): PanelHistoryPolicy {
  const history = historyRecord(controls)
  return {
    archiveSealDays: nonNegativeInteger(history?.archiveSealDays, 30),
    retentionDays: nonNegativeInteger(history?.retentionDays, 0),
  }
}

/** Save the hub-wide retained-history choice through the panel settings API. */
export function saveHistorySetting(enabled: boolean): Promise<unknown> {
  return getPanelHubClient().history.updateSettings({ enabled })
}

/** Save the archive-sealing and retention ages for saved history. */
export function saveHistoryPolicy(policy: PanelHistoryPolicy): Promise<unknown> {
  return getPanelHubClient().history.updateSettings(policy)
}

/** Clear every saved transcript and its metadata without deleting live threads. */
export function clearSavedHistory(): Promise<unknown> {
  return getPanelHubClient().history.clear()
}

/** Update one boolean server setting and expose the in-flight and failure state. */
export function useHistorySetting(history: PanelHistorySetting, onChanged: () => void) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  const toggle = () => {
    setPending(true)
    setError(undefined)
    void saveHistorySetting(!history.enabled)
      .then(onChanged)
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => setPending(false))
  }

  return { pending, error, toggle }
}

/** Save policy edits and clear saved history from the panel controls. */
export function useHistoryPolicy(policy: PanelHistoryPolicy, onChanged: () => void) {
  const [pending, setPending] = useState<'save' | 'clear'>()
  const [error, setError] = useState<string>()

  const save = (next: PanelHistoryPolicy) => {
    setPending('save')
    setError(undefined)
    void saveHistoryPolicy(next)
      .then(onChanged)
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => setPending(undefined))
  }

  const clearAll = (onSettled?: () => void) => {
    setPending('clear')
    setError(undefined)
    void clearSavedHistory()
      .then(onChanged)
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        setPending(undefined)
        onSettled?.()
      })
  }

  return { pending, error, save, clearAll, policy }
}
