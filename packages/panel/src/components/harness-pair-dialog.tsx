import { useState } from 'react'
import { NativeDialog } from '@clara/ui/components/native-dialog'
import type { PanelSnapshot } from '@clara/shared-types'
import { useHarnessPairing } from '../lib/use-harness-pairing.ts'
import { HarnessSelectPortalProvider } from './harness-select-portal.tsx'
import { HarnessPairContent, HarnessPairFooter, HarnessPairHeader } from './harness-pair-views.tsx'

export function HarnessPairDialog({
  open,
  snapshot,
  now,
  onChanged,
  onClose,
  initialCode,
}: {
  open: boolean
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
  onClose: () => void
  initialCode?: string
}) {
  const [dialogElement, setDialogElement] = useState<HTMLDialogElement | null>(null)
  const flow = useHarnessPairing({
    open,
    snapshot,
    now,
    onChanged,
    onClose,
    ...(initialCode ? { initialCode } : {}),
  })

  return (
    <NativeDialog
      ref={setDialogElement}
      open={open}
      onOpenChange={(next) => {
        if (!next) void flow.close()
      }}
      className="panel-setup-dialog panel-pair-dialog"
      aria-labelledby="panel-harness-pair-title"
    >
      <HarnessSelectPortalProvider container={dialogElement}>
        <div className="panel-setup-card">
          <HarnessPairHeader pending={flow.pending} onClose={() => void flow.close()} />
          <div className="panel-setup-body">
            <HarnessPairContent flow={flow} now={now} />
          </div>
          <HarnessPairFooter flow={flow} />
        </div>
      </HarnessSelectPortalProvider>
    </NativeDialog>
  )
}
