import { useEffect, useState } from 'react'
import type { PanelSnapshot } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { findFeature } from '../../lib/feature-control.ts'
import { groupHarnessDevices, harnessDeviceCounts } from '../../lib/harness-devices.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { useSshLinks } from '../../lib/use-ssh-links.ts'
import { HarnessDevicesList } from '../harness-devices-list.tsx'
import { HarnessPairDialog } from '../harness-pair-dialog.tsx'
import { HubRunnerCard } from '../hub-runner-card.tsx'
import { Badge, Notice } from '../primitives.tsx'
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
  const feature = findFeature(snapshot.controls, 'opencode')
  const adapterClients = snapshot.clients.filter((client) => client.kind === 'adapter')
  const notice = snapshot.harness.error
  const { devicesOnline, adaptersOnline } = harnessDeviceCounts(
    snapshot.harnesses,
    groupHarnessDevices(snapshot.harnesses, sshLinks.links ?? [])
  )

  useEffect(() => {
    if (!initialPairingCode) return
    setPairingCode(initialPairingCode)
    setPairingOpen(true)
  }, [initialPairingCode])

  return (
    <View
      id="devices"
      kicker="Hosts"
      title="Devices"
      meta={
        <>
          <Badge tone={devicesOnline > 0 ? 'info' : 'neutral'}>
            {devicesOnline} {devicesOnline === 1 ? 'device' : 'devices'} online
          </Badge>
          <Badge tone={adaptersOnline > 0 ? 'info' : 'neutral'}>
            {adaptersOnline} {adaptersOnline === 1 ? 'adapter' : 'adapters'} online
          </Badge>
        </>
      }
      description="The devices running each paired harness adapter, and the hub runner on this machine."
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
        <HarnessDevicesList
          harnesses={snapshot.harnesses}
          clients={adapterClients}
          enabled={feature.desired}
          sshLinks={sshLinks}
          active={active}
          now={now}
          onChanged={onChanged}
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
