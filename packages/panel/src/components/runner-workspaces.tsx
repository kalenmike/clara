import { useState } from 'react'
import { CircleNotchIcon, StopIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { InlineCode, List, ListItem, Text } from '@clara/ui/components/typography'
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
        <Text variant="caption" tone="muted">
          No workspaces are desired or disabled.
        </Text>
      ) : (
        <List plain className="divide-y divide-border" aria-label="Runner workspaces">
          {desired.map((path) => (
            <ListItem key={path} className="flex items-center justify-between gap-2 py-1.5">
              <Text as="span" variant="caption" font="mono" className="min-w-0 break-all">
                {redact(path)}
              </Text>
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
            </ListItem>
          ))}
          {disabled.map((path) => (
            <ListItem key={path} className="flex items-center justify-between gap-2 py-1.5">
              <Text as="span" variant="caption" tone="muted" className="min-w-0">
                <Text as="span" variant="inherit" font="mono" className="block break-all">
                  {redact(path)}
                </Text>
                <Text as="span" variant="caption" className="block break-all">
                  Resume with{' '}
                  <InlineCode>{redact(resumeWorkspaceCommand(device, path))}</InlineCode>
                </Text>
              </Text>
              <StatusBadge tone="neutral">Disabled</StatusBadge>
            </ListItem>
          ))}
        </List>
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
        <Label
          variant="caption"
          className="block min-w-0 flex-1 leading-normal font-normal text-muted-foreground"
        >
          Stop another workspace by path
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="/path/to/workspace"
            className="mt-1 h-7"
          />
        </Label>
        <Button type="submit" variant="outline" size="xs" disabled={draft.trim() === '' || busy}>
          Stop workspace
        </Button>
      </form>
    </Section>
  )
}
