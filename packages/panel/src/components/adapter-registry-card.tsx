import { useCallback, useEffect, useState } from 'react'
import { DownloadIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelControls, PanelInstallInfo } from '@clara/shared-types'
import { formatTimestamp } from '../lib/format.ts'
import { fetchInstallInfo, registryCheckedAt } from '../lib/install.ts'
import { postPanel } from '../lib/panel-api.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Badge, CardBody, CollapsibleCard, Notice, Toggle } from './primitives.tsx'

export function AdapterRegistryCard({
  controls,
  onChanged,
}: {
  controls: PanelControls
  onChanged: () => void
}) {
  const { redact } = usePeek()
  const [info, setInfo] = useState<PanelInstallInfo>()
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const enabled = controls.install.enabled

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError(undefined)
    try {
      setInfo(await fetchInstallInfo({ refresh }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = async () => {
    setPending(true)
    setError(undefined)
    try {
      await postPanel('/panel/api/v1/install/settings', { enabled: !enabled })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  const entries = info?.registry.entries ?? []
  const checkedAt = registryCheckedAt(info)
  const status = loading
    ? 'Reading the registry sources.'
    : info
      ? availabilityText(info, checkedAt)
      : undefined

  return (
    <CollapsibleCard
      title="Adapter setup"
      description="Resolved adapter releases and install commands"
      icon={<DownloadIcon className="size-4" aria-hidden="true" />}
      action={
        <Badge tone={enabled ? 'success' : 'neutral'}>{enabled ? 'Setup on' : 'Setup off'}</Badge>
      }
      control={
        <Toggle
          checked={enabled}
          onChange={() => void toggle()}
          label="Allow adapter setup"
          state={pending ? 'pending' : enabled ? 'on' : 'off'}
          disabled={pending}
        />
      }
    >
      <CardBody>
        {error ? <Notice tone="danger">{redact(error)}</Notice> : null}
        <p className="text-muted-foreground text-[11px]">
          The hub reads each verified source and builds the install command. It never downloads,
          bundles, or runs the adapter; the person runs the command on the harness machine.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void load(true)}
            disabled={loading}
            aria-busy={loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading ? 'Checking…' : 'Check registry'}
          </Button>
          <span role="status" aria-live="polite" className="text-muted-foreground text-[10px]">
            {status}
          </span>
        </div>
        <div className="space-y-2 pt-1">
          {entries.map((entry) => {
            const installedMismatch =
              entry.installedVersion &&
              entry.manifest &&
              entry.installedVersion !== entry.manifest.version
            return (
              <div
                key={entry.kind}
                className="space-y-1 rounded-md border border-border px-2.5 py-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entry.kind}</span>
                  {entry.ok && entry.manifest ? (
                    <>
                      <Badge tone="info">v{entry.manifest.version}</Badge>
                      {entry.installedVersion ? (
                        <Badge tone={installedMismatch ? 'warning' : 'success'}>
                          installed v{entry.installedVersion}
                        </Badge>
                      ) : null}
                      <span className="text-muted-foreground">
                        {entry.candidates.length} source
                        {entry.candidates.length === 1 ? '' : 's'} ·{' '}
                        {Object.keys(entry.manifest.artifacts).length} platform build
                        {Object.keys(entry.manifest.artifacts).length === 1 ? '' : 's'}
                      </span>
                    </>
                  ) : (
                    <Badge tone="danger">{entry.error ? 'Unavailable' : 'Not checked'}</Badge>
                  )}
                  {entry.provider && entry.registryId ? (
                    <Badge tone="neutral">
                      {entry.provider} · {entry.registryId}
                    </Badge>
                  ) : null}
                  {entry.signed === false ? <Badge tone="warning">unsigned</Badge> : null}
                  {entry.stale ? <Badge tone="warning">cached</Badge> : null}
                </div>
                <div className="text-muted-foreground min-w-0 truncate font-mono text-[10px]">
                  {entry.manifestUrl}
                </div>
                {entry.candidates.length > 1 ? (
                  <div className="text-muted-foreground text-[10px]">
                    {entry.candidates
                      .map((candidate) => `${candidate.registryId} v${candidate.version}`)
                      .join(' · ')}
                  </div>
                ) : null}
                {entry.installedRegistryId && entry.installedRegistryId !== entry.registryId ? (
                  <div className="text-amber-700 dark:text-amber-300">
                    The connected adapter came from {entry.installedRegistryId}
                    {entry.installedProvider ? ` (${entry.installedProvider})` : ''}. The winning
                    source today is {entry.registryId ?? 'unknown'}.
                  </div>
                ) : null}
                {installedMismatch ? (
                  <div className="text-amber-700 dark:text-amber-300">
                    The connected adapter reports v{entry.installedVersion}. Update it from the
                    paired harness list to move it to v{entry.manifest?.version}.
                  </div>
                ) : null}
                {entry.shadowed.length > 0 ? (
                  <div className="text-[10px] text-amber-700 dark:text-amber-300">
                    {entry.shadowed.length} lower-priority candidate
                    {entry.shadowed.length === 1 ? '' : 's'} shadowed:{' '}
                    {entry.shadowed
                      .map((candidate) => `${candidate.registryId} v${candidate.version}`)
                      .join(', ')}
                  </div>
                ) : null}
                {entry.ignored.length > 0 ? (
                  <div className="text-[10px] text-amber-700 dark:text-amber-300">
                    {entry.ignored.length} clara package
                    {entry.ignored.length === 1 ? '' : 's'} ignored from an untrusted source:{' '}
                    {entry.ignored
                      .map((item) => `${item.registryId} ${item.product} v${item.version}`)
                      .join(', ')}
                  </div>
                ) : null}
                {entry.error ? (
                  <div className="text-red-700 dark:text-red-300">{redact(entry.error)}</div>
                ) : null}
              </div>
            )
          })}
        </div>
        {entries.length === 0 && !loading ? (
          <p className="text-muted-foreground text-[11px]">
            No adapter release is available from the configured registry sources.
          </p>
        ) : null}
        <p className="text-muted-foreground pt-1 text-[10px]">
          Choose a source when more than one publishes a harness release while pairing. The winning
          source is shown above; the pairing dialog can override it for one install.
        </p>
      </CardBody>
    </CollapsibleCard>
  )
}

function availabilityText(info: PanelInstallInfo, checkedAt: string | undefined): string {
  const state = info.available
    ? 'Install actions are available.'
    : (info.reason ?? 'Install actions are off.')
  return checkedAt ? `Checked ${formatTimestamp(checkedAt)}. ${state}` : state
}
