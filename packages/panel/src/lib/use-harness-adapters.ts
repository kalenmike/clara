import { useCallback, useEffect, useState } from 'react'
import type {
  PanelHarness,
  PanelHarnessTestResult,
  PanelHarnessUpdateResult,
  PanelInstallInfo,
} from '@clara/shared-types'
import { harnessIsOnline } from './harness-lifecycle.ts'
import { notifyHarnessTest } from './harness-test-toast.ts'
import { getPanelHubClient } from './hub-api.ts'
import { adapterRepairCommand, fetchInstallInfo } from './install.ts'
import { usePeek } from './peek-context.tsx'

export type HarnessAdapterUpdate = {
  id: string
  kind: string
  from: string
  to: string
  startedAt: number
}

export type HarnessAdapterUpdateTarget = {
  connection: PanelHarness
  to: string
}

export type HarnessAdapterUpdateFailure = {
  message: string
  kind: string
}

/** How long an adapter update may take before the panel calls it failed. */
const UPDATE_TIMEOUT_MS = 3 * 60_000

export type AdapterLifecycleAction = 'start' | 'stop'

/** Ask the hub to start or stop an adapter installed on its own machine. */
export async function sendAdapterLifecycleAction(
  connection: Pick<PanelHarness, 'kind'>,
  action: AdapterLifecycleAction
): Promise<{ ok: true }> {
  return getPanelHubClient().adapters.action({ kind: connection.kind, action })
}

/**
 * Owns the registry lookup and the async actions behind the adapter mini
 * cards: test (reported as a toast), local start/stop, remote update, forget,
 * and permanent delete. Keeping it in a hook leaves the cards about
 * presentation.
 */
export function useHarnessAdapters({
  harnesses,
  enabled,
  onChanged,
}: {
  harnesses: PanelHarness[]
  enabled: boolean
  onChanged: () => void
}) {
  const { redact } = usePeek()
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState<string>()
  const [installInfo, setInstallInfo] = useState<PanelInstallInfo>()
  const [updateTarget, setUpdateTarget] = useState<HarnessAdapterUpdateTarget | null>(null)
  const [update, setUpdate] = useState<HarnessAdapterUpdate>()
  const [updateFailure, setUpdateFailure] = useState<HarnessAdapterUpdateFailure>()

  const loadInstallInfo = useCallback(async () => {
    try {
      setInstallInfo(await fetchInstallInfo())
    } catch {
      // The update action reports its own error when the registry is unavailable.
    }
  }, [])

  useEffect(() => {
    if (enabled) void loadInstallInfo()
  }, [enabled, loadInstallInfo])

  // An adapter that reconnects with the new version finishes the update.
  useEffect(() => {
    if (!update) return
    const connection = harnesses.find((item) => item.id === update.id)
    if (
      connection &&
      harnessIsOnline(connection) &&
      connection.adapterVersion &&
      connection.adapterVersion !== update.from
    ) {
      setUpdate(undefined)
      setUpdateFailure(undefined)
    }
  }, [harnesses, update])

  // Poll by watching the snapshot, but do not spin forever if it never reports.
  useEffect(() => {
    if (!update) return
    const remaining = Math.max(0, UPDATE_TIMEOUT_MS - (Date.now() - update.startedAt))
    const timer = window.setTimeout(() => {
      setUpdate(undefined)
      setUpdateFailure({
        message:
          'The adapter did not reconnect with the new version. Check its log or run the repair command below on the harness machine.',
        kind: harnesses.find((item) => item.id === update.id)?.kind ?? '',
      })
    }, remaining)
    return () => window.clearTimeout(timer)
  }, [update, harnesses])

  const runUpdate = async (connection: PanelHarness) => {
    setPending(`update:${connection.id}`)
    setUpdateFailure(undefined)
    try {
      const result: PanelHarnessUpdateResult = await getPanelHubClient().harness.update({
        id: connection.id,
      })
      setUpdate({
        id: connection.id,
        kind: connection.kind,
        from: result.from,
        to: result.to,
        startedAt: Date.now(),
      })
      setUpdateTarget(null)
      onChanged()
      void loadInstallInfo()
    } catch (cause) {
      setUpdateFailure({ message: errorMessage(cause), kind: connection.kind })
      setUpdateTarget(null)
    } finally {
      setPending(undefined)
    }
  }

  const runTest = async (connection: PanelHarness) => {
    setPending(`test:${connection.id}`)
    setError(undefined)
    try {
      const result: PanelHarnessTestResult = await getPanelHubClient().harness.test({
        id: connection.id,
      })
      notifyHarnessTest(connection.label?.trim() || connection.kind, result, redact)
      onChanged()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setPending(undefined)
    }
  }

  const runLifecycle = async (connection: PanelHarness, action: AdapterLifecycleAction) => {
    setPending(`adapter:${action}:${connection.id}`)
    setError(undefined)
    try {
      await sendAdapterLifecycleAction(connection, action)
      onChanged()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setPending(undefined)
    }
  }

  const forget = async (connection: PanelHarness) => {
    setPending(`forget:${connection.id}`)
    setError(undefined)
    try {
      await getPanelHubClient().harness.forget({ id: connection.id })
      onChanged()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setPending(undefined)
    }
  }

  const purge = async (connection: PanelHarness) => {
    setPending(`delete:${connection.id}`)
    setError(undefined)
    try {
      await getPanelHubClient().harness.remove({ id: connection.id })
      onChanged()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setPending(undefined)
    }
  }

  const repair = updateFailure ? adapterRepairCommand(installInfo, updateFailure.kind) : undefined

  return {
    redact,
    pending,
    error,
    installInfo,
    update,
    updateFailure,
    updateTarget,
    setUpdateTarget,
    repair,
    runTest,
    runUpdate,
    runLifecycle,
    forget,
    purge,
  }
}

export type HarnessAdaptersState = ReturnType<typeof useHarnessAdapters>

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
