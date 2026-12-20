import { useEffect, useState } from 'react'
import type { PanelSnapshot } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { findFeature } from '../../lib/feature-control.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { useSshLinks } from '../../lib/use-ssh-links.ts'
import { HarnessAdaptersCard } from '../harness-adapters-card.tsx'
import { HarnessDevicesCard } from '../harness-devices-card.tsx'
import { HarnessPairDialog } from '../harness-pair-dialog.tsx'
import { HubRunnerCard } from '../hub-runner-card.tsx'
import { Notice } from '../primitives.tsx'
import { View } from '../shell/view.tsx'

export function HarnessView({
  snapshot,
  now,
  onChanged,
  active,
  initialPairingCode,
}: {
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
  active: boolean
  initialPairingCode?: string
}) {
  const { redact } = usePeek()
  const sshLinks = useSshLinks({ active })
  const [pairingOpen, setPairingOpen] = useState(Boolean(initialPairingCode))
  const [pairingCode, setPairingCode] = useState(initialPairingCode)
  const [highlightedHarnessId, setHighlightedHarnessId] = useState<string>()
  const feature = findFeature(snapshot.controls, 'opencode')
  const adapterClients = snapshot.clients.filter((client) => client.kind === 'adapter')
  const notice = snapshot.harness.error

  useEffect(() => {
    if (!initialPairingCode) return
    setPairingCode(initialPairingCode)
    setPairingOpen(true)
  }, [initialPairingCode])

  return (
    <View
      id="devices"
      kicker={`Devices · ${snapshot.harness.online} of ${snapshot.harness.paired} online`}
      title="Devices"
      description="Paired harness adapters, the devices they run on, and the hub runner on this machine."
      actions={
        <Button type="button" onClick={() => setPairingOpen(true)}>
          Pair Harness
        </Button>
      }
    >
      {notice ? (
        <div className="mb-3">
          <Notice tone="danger">{redact(notice)}</Notice>
        </div>
      ) : null}
      <div className="space-y-3">
        <HarnessAdaptersCard
          harnesses={snapshot.harnesses}
          clients={adapterClients}
          enabled={feature.desired}
          onChanged={onChanged}
          now={now}
          highlightedHarnessId={highlightedHarnessId}
          onHoverHarness={(id) => setHighlightedHarnessId(id)}
        />
        <HarnessDevicesCard
          harnesses={snapshot.harnesses}
          sshLinks={sshLinks}
          now={now}
          highlightedHarnessId={highlightedHarnessId}
          onHoverHarness={(id) => setHighlightedHarnessId(id)}
        />
        <HubRunnerCard active={active} now={now} onChanged={onChanged} />
      </div>
      <HarnessPairDialog
        open={pairingOpen}
        snapshot={snapshot}
        now={now}
        onChanged={onChanged}
        onClose={() => {
          setPairingOpen(false)
          setPairingCode(undefined)
        }}
        {...(pairingCode ? { initialCode: pairingCode } : {})}
      />
    </View>
  )
}
