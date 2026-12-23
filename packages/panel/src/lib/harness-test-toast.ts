import { toast } from '@clara/ui/components/sonner'
import type { PanelHarnessTestResult } from '@clara/shared-types'
import { harnessProbeCopy } from './harness-state.ts'

/** The panel's own toaster, kept apart from any toaster on a host page. */
export const PANEL_TOASTER_ID = 'panel'

/**
 * Report an adapter connection test as a transient toast. It closes on its own
 * or when clicked, so a result never lingers at the top of the Devices card.
 */
export function notifyHarnessTest(
  name: string,
  result: PanelHarnessTestResult,
  redact: (text: string) => string
): void {
  if (result.ok) {
    const version = result.version ? ` · ${result.version}` : ''
    toast.success(redact(`${name}: connection ok${version} · ${result.latencyMs} ms`), {
      toasterId: PANEL_TOASTER_ID,
    })
    return
  }
  const copy = harnessProbeCopy(result)
  toast.error(redact(`${name}: ${copy.title}`), {
    toasterId: PANEL_TOASTER_ID,
    ...(copy.detail ? { description: redact(copy.detail) } : {}),
  })
}
