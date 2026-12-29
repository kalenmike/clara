import { NativeDialog } from '@clara/ui/components/native-dialog'
import type { PanelSnapshot } from '@clara/shared-types'
import { useClientPairing } from '../lib/use-client-pairing.ts'
import { PairClientContent, PairClientFooter, PairClientHeader } from './pair-client-views.tsx'

export function PairClientDialog({
  open,
  snapshot,
  now,
  onChanged,
  onClose,
}: {
  open: boolean
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
  onClose: () => void
}) {
  const flow = useClientPairing({ open, snapshot, now, onChanged, onClose })

  return (
    <NativeDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) void flow.close()
      }}
      className="panel-setup-dialog panel-pair-dialog"
      aria-labelledby="panel-pair-title"
    >
      <div className="panel-setup-card">
        <PairClientHeader pending={flow.pending} onClose={() => void flow.close()} />
        <div className="panel-setup-body">
          <PairClientContent flow={flow} now={now} />
        </div>
        <PairClientFooter flow={flow} />
      </div>
    </NativeDialog>
  )
}
