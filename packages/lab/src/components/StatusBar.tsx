import { claraVersionLabel } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { labBuildTitle, labDisplayVersion } from '../lib/build-info'
import type { LabTab } from '../lib/settings'
import type { LabSnapshot, PreflightResult } from '../types'
import { Icon } from './Icon'

export function StatusBar({
  snapshot,
  workspace,
  preflight,
  preflightError,
  onTab,
}: {
  snapshot: LabSnapshot
  workspace: string
  preflight: PreflightResult | null
  preflightError: string | null
  onTab: (tab: LabTab) => void
}) {
  const checks = preflight
    ? [preflight.host.ok, preflight.runtime.ok, !preflight.adapter.required || preflight.adapter.ok]
    : []
  const issues = checks.filter((ok) => !ok).length
  const setupTone = preflightError || issues ? 'bad' : preflight ? 'ok' : 'idle'

  return (
    <footer className="statusbar">
      <div className="statusbar-group">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={`status-item tone-${snapshot.connected ? 'ok' : 'bad'}`}
          title={snapshot.lastError ?? 'Open the settings view'}
          onClick={() => onTab('settings')}
        >
          <span className="status-dot" />
          {snapshot.connected ? 'Engine' : 'Engine offline'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={`status-item tone-${setupTone}`}
          title={preflightError ?? 'Open setup'}
          onClick={() => onTab('settings')}
        >
          <Icon name={setupTone === 'ok' ? 'check' : 'alert'} size={12} />
          {preflightError
            ? 'Setup failed'
            : preflight
              ? issues
                ? `Setup · ${issues} issue${issues === 1 ? '' : 's'}`
                : 'Setup ready'
              : 'Setup unchecked'}
        </Button>
      </div>
      <div className="statusbar-group statusbar-meta">
        <Text as="span" variant="inherit" font="mono" className="status-text status-workspace">
          {workspace || 'No workspace selected'}
        </Text>
        <Text as="span" variant="inherit" font="mono" className="status-text status-counts">
          {snapshot.calls.length} calls · {snapshot.events.length} events
        </Text>
        <Text
          as="span"
          variant="inherit"
          font="mono"
          className="status-text status-version"
          title={labBuildTitle}
        >
          {claraVersionLabel('lab', labDisplayVersion)}
        </Text>
      </div>
    </footer>
  )
}
