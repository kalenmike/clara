import { ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { PANEL_API_VERSION, claraVersionLabel, type PanelSnapshot } from '@clara/shared-types'
import { panelBuildTitle, panelDisplayVersion } from '../../lib/build-info.ts'
import { buildHealth, type HealthTone } from '../../lib/health.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import type { PanelTab } from '../../lib/tabs.ts'

const TONE_CLASS: Record<HealthTone, string> = {
  ok: 'tone-ok',
  warn: 'tone-warn',
  bad: 'tone-bad',
  idle: 'tone-idle',
}

export function StatusBar({
  data,
  onSelect,
  refreshing,
  onRefresh,
}: {
  data?: PanelSnapshot
  onSelect: (tab: PanelTab) => void
  refreshing: boolean
  onRefresh: () => void
}) {
  const { redact } = usePeek()
  const versionLabel = claraVersionLabel('hub', panelDisplayVersion)
  const versionTitle = `${panelBuildTitle} · API v${data?.apiVersion ?? PANEL_API_VERSION}`

  if (!data) {
    return (
      <footer className="panel-statusbar">
        <div className="panel-status-group">
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          <Text as="span" variant="micro" tone="muted" className="panel-status-item">
            <span className="panel-status-dot" aria-hidden="true" />
            Connecting
          </Text>
        </div>
        <div className="panel-status-group panel-status-meta">
          <Text
            as="span"
            variant="inherit"
            font="mono"
            className="panel-status-text"
            title={versionTitle}
          >
            {versionLabel}
          </Text>
        </div>
      </footer>
    )
  }

  const health = buildHealth(data)
  const [harness, local, relay, push, orchestration] = health
  const activeClients = data.clients.filter((client) => client.kind === 'device').length
  const pairing = data.clients.filter((client) => client.kind === 'enroll').length
  const clientsLabel = pairing
    ? `${activeClients} clients · ${pairing} pairing`
    : `${activeClients} client${activeClients === 1 ? '' : 's'}`

  return (
    <footer className="panel-statusbar">
      <div className="panel-status-group">
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        <StatusItem
          tone={data.controls.stopped ? 'warn' : 'ok'}
          label={data.controls.stopped ? 'Connections off' : 'Connections on'}
          title={
            data.controls.stopped
              ? 'External connections are off. Open Overview to go online.'
              : 'External connections are on.'
          }
          onClick={() => onSelect('overview')}
        />
        <StatusItem
          tone={harness.tone}
          label={`Devices · ${harness.status}`}
          title={redact(harness.detail)}
          onClick={() => onSelect('devices')}
        />
        <StatusItem
          tone={local.tone}
          label={`Local · ${data.local.connections}`}
          title={redact(local.detail)}
          onClick={() => onSelect('connections')}
        />
        <StatusItem
          tone={relay.tone}
          label={`Relay · ${relay.status}`}
          title={redact(relay.detail)}
          onClick={() => onSelect('connections')}
        />
        <StatusItem
          tone={push.tone}
          label={
            data.push.failing > 0
              ? `Push · ${data.push.failing} failing`
              : `Push · ${data.push.subscriptions}`
          }
          title={redact(push.detail)}
          onClick={() => onSelect('connections')}
        />
        <StatusItem
          tone={orchestration.tone}
          label={`Orchestration · ${orchestration.status}`}
          title={redact(orchestration.detail)}
          onClick={() => onSelect(orchestration.tab)}
        />
        <StatusItem
          tone="idle"
          label={clientsLabel}
          title="Open the connected clients view"
          onClick={() => onSelect('clients')}
        />
      </div>
      <div className="panel-status-group panel-status-meta">
        <Text
          as="span"
          variant="inherit"
          font="mono"
          className="panel-status-text"
          title={versionTitle}
        >
          {versionLabel}
        </Text>
      </div>
    </footer>
  )
}

function RefreshControl({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="panel-status-item panel-status-refresh h-auto justify-start rounded-none font-normal focus-visible:ring-0 active:translate-y-0"
      aria-label="Refresh the hub snapshot"
      title="Refresh the hub snapshot"
      onClick={onRefresh}
      disabled={refreshing}
    >
      <ArrowsClockwiseIcon
        className={`size-3 ${refreshing ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span className="panel-status-refresh-label">Refresh</span>
    </Button>
  )
}

function StatusItem({
  tone,
  label,
  title,
  onClick,
}: {
  tone: HealthTone
  label: string
  title?: string
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={`panel-status-item ${TONE_CLASS[tone]} h-auto justify-start rounded-none font-normal focus-visible:ring-0 active:translate-y-0`}
      title={title}
      onClick={onClick}
    >
      <span className="panel-status-dot" aria-hidden="true" />
      {label}
    </Button>
  )
}
