import { useEffect, useState } from 'react'
import type { PanelHarnessLifecycleState, PanelSnapshot } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { findFeature } from '../../lib/feature-control.ts'
import { groupHarnessDevices, harnessDeviceCounts } from '../../lib/harness-devices.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { useSshLinks } from '../../lib/use-ssh-links.ts'
import { HarnessDevicesList } from '../harness-devices-list.tsx'
import { HarnessPairDialog } from '../harness-pair-dialog.tsx'
import { View } from '../shell/view.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { Text } from '@clara/ui/components/typography'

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
  const activeHarnesses = snapshot.harnesses.filter((harness) => !harness.forgottenAt)
  const countState = (state: PanelHarnessLifecycleState) =>
    activeHarnesses.filter((harness) => harness.lifecycle?.state === state).length
  const starting = countState('starting')
  const stopping = countState('stopping')
  const errored = countState('error')
  const stopped = countState('offline')

  useEffect(() => {
    if (!initialPairingCode) return
    setPairingCode(initialPairingCode)
    setPairingOpen(true)
  }, [initialPairingCode])

  return (
    <View
      id="devices"
      title="Devices"
      meta={
        <Text as="span" variant="caption" tone="muted">
          {devicesOnline} {devicesOnline === 1 ? 'device' : 'devices'} · {adaptersOnline}{' '}
          {adaptersOnline === 1 ? 'adapter' : 'adapters'} online
          {starting > 0 ? ` · ${starting} starting` : ''}
          {stopping > 0 ? ` · ${stopping} stopping` : ''}
          {errored > 0 ? ` · ${errored} ${errored === 1 ? 'error' : 'errors'}` : ''}
          {stopped > 0 ? ` · ${stopped} offline` : ''}
        </Text>
      }
      actions={
        <Button type="button" onClick={() => setPairingOpen(true)}>
          Pair harness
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
