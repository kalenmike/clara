import { useEffect, useState } from 'react'
import type { PanelSnapshot } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { findFeature } from '../../lib/feature-control.ts'
import { groupHarnessDevices, harnessDeviceCounts } from '../../lib/harness-devices.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { useSshLinks } from '../../lib/use-ssh-links.ts'
import { HarnessDevicesList } from '../harness-devices-list.tsx'
import { HarnessPairDialog } from '../harness-pair-dialog.tsx'
import { View } from '../shell/view.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'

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
  const hub = {
    container: snapshot.agent.container,
    ...(snapshot.agent.hostname ? { hostname: snapshot.agent.hostname } : {}),
  }
  const { devicesOnline, adaptersOnline } = harnessDeviceCounts(
    snapshot.harnesses,
    groupHarnessDevices(snapshot.harnesses, sshLinks.links ?? [], hub)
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
          <StatusBadge tone={devicesOnline > 0 ? 'info' : 'neutral'}>
            {devicesOnline} {devicesOnline === 1 ? 'device' : 'devices'} online
          </StatusBadge>
          <StatusBadge tone={adaptersOnline > 0 ? 'info' : 'neutral'}>
            {adaptersOnline} {adaptersOnline === 1 ? 'adapter' : 'adapters'} online
          </StatusBadge>
        </>
      }
      description="The hub machine and every device running a paired harness adapter, each with its script runner."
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
          hub={hub}
          active={active}
          now={now}
          onChanged={onChanged}
        />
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
