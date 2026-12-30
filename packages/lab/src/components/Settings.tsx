import type { ReactNode } from 'react'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Notice } from '@clara/ui/patterns/notice'
import { Button } from '@clara/ui/components/button'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  Heading,
  InlineCode,
  Strong,
  Text,
} from '@clara/ui/components/typography'
import type { LabSnapshot, PreflightResult } from '../types'
import { friendlyError } from '../lib/errors'
import { Icon } from './Icon'
import { UiSizeControl } from './UiSizeControl'

export function SettingsView({
  snapshot,
  hostWorkspace,
  onHostWorkspace,
  browsing,
  onBrowse,
  preflight,
  loading,
  error,
  onCheck,
  onReconnect,
  onEnableAdapter,
  onRemoveAdapter,
}: {
  snapshot: LabSnapshot
  hostWorkspace: string
  onHostWorkspace: (value: string) => void
  browsing: boolean
  onBrowse: () => void
  preflight: PreflightResult | null
  loading: boolean
  error: string | null
  onCheck: () => void
  onReconnect: () => void
  onEnableAdapter: () => void
  onRemoveAdapter: (id: string) => void
}) {
  const runtime = snapshot.engineWorkspace
  const friendly = error ? friendlyError(error, 'runtime') : null
  const ok = Boolean(
    preflight &&
    preflight.host.ok &&
    preflight.runtime.ok &&
    (!preflight.adapter.required || preflight.adapter.ok)
  )
  const issueCount = preflight
    ? [
        preflight.host.ok,
        preflight.runtime.ok,
        !preflight.adapter.required || preflight.adapter.ok,
      ].filter((value) => !value).length
    : 0
  return (
    <div className="view settings-view">
      <header className="view-head">
        <div>
          <Text as="div" variant="inherit" weight="semibold" overline className="view-kicker">
            Workspace
          </Text>
          <Heading level={1}>Settings</Heading>
          <Text as="p" variant="inherit" tone="muted">
            The lab compiles your local files and probes the running engine. Setup lives here; every
            other view only surfaces problems when they matter.
          </Text>
        </div>
        <div className="view-head-actions">
          <StatusBadge tone={ok ? 'success' : preflight ? 'warning' : 'neutral'}>
            <Icon name={ok ? 'check' : 'alert'} size={14} />
            {preflight
              ? ok
                ? 'Setup ready'
                : `${issueCount} setup issue${issueCount === 1 ? '' : 's'}`
              : 'Setup unchecked'}
          </StatusBadge>
          <Button type="button" onClick={onCheck} disabled={loading} variant="outline">
            <Icon name="refresh" size={14} />
            {loading ? 'Checking…' : 'Run setup check'}
          </Button>
        </div>
      </header>

      {friendly ? (
        <Notice tone="danger" title={`${friendly.title}.`}>
          {friendly.detail}
          {friendly.hint ? (
            <Text as="div" variant="caption" className="mt-1">
              {friendly.hint}
            </Text>
          ) : null}
        </Notice>
      ) : null}

      <div className="settings-grid">
        <UiSizeControl />

        <section className="settings-section">
          <div className="section-head">
            <div>
              <Heading level={2}>Local workspace</Heading>
              <Text as="p" variant="inherit" tone="muted">
                The path the lab compiles, watches, and reads source from.
              </Text>
            </div>
            <StatusBadge tone={preflight?.host.ok ? 'success' : preflight ? 'danger' : 'neutral'}>
              {preflight?.host.ok ? 'readable' : preflight ? 'needs attention' : 'unchecked'}
            </StatusBadge>
          </div>
          <Label className="field-block items-stretch font-normal leading-normal">
            <Text as="span" variant="inherit">
              Files on this machine
            </Text>
            <div className="path-row">
              <Input
                value={hostWorkspace}
                onChange={(event) => onHostWorkspace(event.target.value)}
                placeholder="/home/jet/Projects/clara"
              />
              <Button type="button" onClick={onBrowse} disabled={browsing} variant="outline">
                <Icon name="folder" size={14} />
                {browsing ? 'Browsing…' : 'Browse…'}
              </Button>
            </div>
          </Label>
          <Text as="p" variant="inherit" tone="muted" className="section-note">
            Source watching and the compiled tree follow this path. The engine may use a different
            mount; the service workspace is shown below.
          </Text>
        </section>

        <section className="settings-section">
          <div className="section-head">
            <div>
              <Heading level={2}>Engine</Heading>
              <Text as="p" variant="inherit" tone="muted">
                MCP, events, and the workspace runs actually use.
              </Text>
            </div>
            <StatusBadge tone={snapshot.connected ? 'success' : 'danger'}>
              {snapshot.connected ? 'connected' : 'offline'}
            </StatusBadge>
          </div>
          <DescriptionList className="detail-list">
            <div>
              <DescriptionTerm>URL</DescriptionTerm>
              <DescriptionDetails>
                <InlineCode>{snapshot.engine || '—'}</InlineCode>
              </DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm>Runtime workspace</DescriptionTerm>
              <DescriptionDetails>
                <InlineCode>{runtime || 'Waiting for the engine…'}</InlineCode>
              </DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm>Token</DescriptionTerm>
              <DescriptionDetails>
                {snapshot.tokenPresent ? 'present on the lab server' : 'not found'}
              </DescriptionDetails>
            </div>
          </DescriptionList>
          <div className="inline-actions">
            <Button type="button" onClick={onReconnect} variant="outline">
              <Icon name="refresh" size={14} />
              Reconnect
            </Button>
            {!snapshot.tokenPresent ? (
              <Text as="span" variant="inherit" tone="muted">
                Start the service or set <InlineCode>CLARA_ENGINE_TOKEN</InlineCode>.
              </Text>
            ) : null}
          </div>
        </section>

        <section className="settings-section">
          <div className="section-head">
            <div>
              <Heading level={2}>Strict adapter</Heading>
              <Text as="p" variant="inherit" tone="muted">
                Strict pipelines need a live <InlineCode>clara-lab</InlineCode> adapter for this
                workspace.
              </Text>
            </div>
            <StatusBadge
              tone={
                snapshot.adapters.length
                  ? 'success'
                  : preflight?.adapter.required && !preflight.adapter.ok
                    ? 'warning'
                    : 'neutral'
              }
            >
              {snapshot.adapters.length ? `${snapshot.adapters.length} live` : 'not registered'}
            </StatusBadge>
          </div>
          <div className="adapter-list">
            {snapshot.adapters.map((adapter) => (
              <div key={adapter.id} className="adapter-row">
                <div>
                  <Strong>{adapter.harness}</Strong>
                  <Text as="div" variant="inherit" tone="muted">
                    {adapter.workspace} · heartbeat {adapter.heartbeat_at}
                  </Text>
                  <InlineCode>{adapter.capabilities}</InlineCode>
                </div>
                <Button
                  type="button"
                  onClick={() => onRemoveAdapter(adapter.id)}
                  variant="ghost"
                  size="xs"
                >
                  Remove
                </Button>
              </div>
            ))}
            {!snapshot.adapters.length ? (
              <EmptyState>
                No adapter is registered. Starting a strict run registers one automatically; you can
                also do it here.
              </EmptyState>
            ) : null}
          </div>
          <div className="inline-actions">
            <Button type="button" onClick={onEnableAdapter} variant="outline">
              Register lab adapter
            </Button>
            <Text as="span" variant="inherit" tone="muted">
              For orchestration testing, not real enforcement.
            </Text>
          </div>
        </section>

        <section className="settings-section settings-check">
          <div className="section-head">
            <div>
              <Heading level={2}>Setup check</Heading>
              <Text as="p" variant="inherit" tone="muted">
                Host compile, engine catalog, and strict adapter.
              </Text>
            </div>
            {preflight ? (
              <StatusBadge tone={ok ? 'success' : 'warning'}>
                {ok ? 'all clear' : `${issueCount} blocking`}
              </StatusBadge>
            ) : null}
          </div>
          {preflight ? (
            <div className="preflight">
              <PreflightRow
                label="Host files"
                ok={preflight.host.ok}
                detail={
                  preflight.host.ok
                    ? `${preflight.host.packages ?? 0} packages${
                        preflight.host.targetLabel ? ` · ${preflight.host.targetLabel}` : ''
                      }`
                    : friendlyError(preflight.host.error ?? 'The host preview failed.', 'host')
                        .title
                }
                hint={
                  preflight.host.ok
                    ? preflight.host.configPath
                    : friendlyError(preflight.host.error ?? '', 'host').hint
                }
              />
              <PreflightRow
                label="Engine workspace"
                ok={preflight.runtime.ok}
                detail={
                  preflight.runtime.ok
                    ? `${preflight.runtime.packages ?? 0} packages visible`
                    : friendlyError(
                        preflight.runtime.error ?? 'The engine check failed.',
                        'runtime'
                      ).title
                }
                hint={
                  preflight.runtime.ok
                    ? runtime
                    : friendlyError(preflight.runtime.error ?? '', 'runtime').hint
                }
              />
              <PreflightRow
                label="Strict adapter"
                ok={!preflight.adapter.required || preflight.adapter.ok}
                detail={
                  !preflight.adapter.required
                    ? 'not required for this pipeline'
                    : preflight.adapter.ok
                      ? 'clara-lab adapter is live'
                      : 'required for this pipeline'
                }
                hint={
                  preflight.adapter.required
                    ? preflight.adapter.capabilities?.join(', ')
                    : undefined
                }
              />
            </div>
          ) : (
            <EmptyState>
              Run the setup check after choosing the local workspace. Results are also mirrored into
              the status bar.
            </EmptyState>
          )}
        </section>
      </div>
    </div>
  )
}

function PreflightRow({
  label,
  ok,
  detail,
  hint,
  action,
}: {
  label: string
  ok: boolean
  detail: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="preflight-row">
      <StatusBadge tone={ok ? 'success' : 'warning'}>{ok ? 'OK' : 'Needs attention'}</StatusBadge>
      <div className="preflight-copy">
        <Strong>{label}</Strong>
        <Text as="span" variant="inherit">
          {detail}
        </Text>
        {hint ? (
          <Text as="span" variant="inherit" tone="muted">
            {hint}
          </Text>
        ) : null}
      </div>
      {action ? <div className="preflight-action">{action}</div> : null}
    </div>
  )
}
