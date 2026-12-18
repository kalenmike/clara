import { useState } from 'react'
import type { PanelControls } from '@clara/shared-types'
import { postPanel } from './panel-api.ts'

/** Agreed panel shape for the hub-wide retained-history setting. */
export type PanelHistorySetting = {
  enabled: boolean
}

type ControlsWithHistory = PanelControls & { history?: unknown }

/**
 * Read the retained-history setting from the snapshot. Hubs that predate the
 * setting report no field, which reads as off so capture stays opt-in.
 */
export function readHistorySetting(controls: PanelControls): PanelHistorySetting {
  const history = (controls as ControlsWithHistory).history
  if (!history || typeof history !== 'object') return { enabled: false }
  const enabled = (history as { enabled?: unknown }).enabled
  return { enabled: enabled === true }
}

/** Save the hub-wide retained-history choice through the panel settings API. */
export function saveHistorySetting(enabled: boolean): Promise<unknown> {
  return postPanel('/panel/api/v1/history', { enabled })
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
