import { useState } from 'react'
import { CircleNotchIcon, StopIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import type { HarnessDevice } from '../lib/harness-devices.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { resumeWorkspaceCommand, type RunnerDetails } from '../lib/runner-details.ts'
import { runnerWorkspacePaths, uniqueWorkspacePaths } from '../lib/runners.ts'
import { Section } from './runner-details-parts.tsx'
import { StatusBadge } from '@clara/ui/patterns/status-badge'

export function RunnerWorkspaces({
  device,
  details,
  stopping,
  onStop,
}: {
  device: HarnessDevice
  details: RunnerDetails
  stopping?: string
  onStop: (path: string) => void
}) {
  const { redact } = usePeek()
  const [draft, setDraft] = useState('')
  const disabled = details.device.disabled
  const desired = uniqueWorkspacePaths(
    runnerWorkspacePaths(details.hub?.wanted),
    runnerWorkspacePaths(details.device.desired)
  ).filter((path) => !disabled.includes(path))
  const busy = stopping !== undefined

  return (
    <Section title="Workspaces">
      {desired.length === 0 && disabled.length === 0 ? (
        <p className="text-xs text-muted-foreground">No workspaces are desired or disabled.</p>
      ) : (
        <ul className="divide-y divide-border" aria-label="Runner workspaces">
          {desired.map((path) => (
            <li key={path} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 font-mono text-xs break-all">{redact(path)}</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="shrink-0"
                aria-label={`Stop workspace ${redact(path)}`}
                onClick={() => onStop(path)}
                disabled={busy}
              >
                {stopping === path ? (
                  <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <StopIcon className="size-3" aria-hidden="true" />
                )}
                Stop workspace
              </Button>
            </li>
          ))}
          {disabled.map((path) => (
            <li key={path} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 text-xs text-muted-foreground">
                <span className="block font-mono break-all">{redact(path)}</span>
                <span className="block text-[11px] break-all">
                  Resume with <code>{redact(resumeWorkspaceCommand(device, path))}</code>
                </span>
              </span>
              <StatusBadge tone="neutral">Disabled</StatusBadge>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-2 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const path = draft.trim()
          if (!path || busy) return
          onStop(path)
          setDraft('')
        }}
      >
        <label className="min-w-0 flex-1 text-xs text-muted-foreground">
          Stop another workspace by path
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="/path/to/workspace"
            className="mt-1 h-7 text-xs"
          />
        </label>
        <Button type="submit" variant="outline" size="xs" disabled={draft.trim() === '' || busy}>
          Stop workspace
        </Button>
      </form>
    </Section>
  )
}
