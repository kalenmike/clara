import { useState } from 'react'
import type { PanelSshLinkInput } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import {
  sshLinkDraft,
  validateSshLinkDraft,
  type SshLinkDraft,
  type SshLinkDraftErrors,
} from '../lib/ssh-links.ts'

type TargetMode = 'alias' | 'hostname'

export function SshLinkForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (input: PanelSshLinkInput) => Promise<boolean>
  onCancel: () => void
}) {
  const [mode, setMode] = useState<TargetMode>('alias')
  const [draft, setDraft] = useState<SshLinkDraft>(() => sshLinkDraft())
  const [errors, setErrors] = useState<SshLinkDraftErrors>({})
  const [submitting, setSubmitting] = useState(false)

  const update = (patch: Partial<SshLinkDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setErrors({})
  }

  const chooseMode = (next: TargetMode) => {
    setMode(next)
    setDraft((current) => ({
      ...current,
      ...(next === 'alias' ? { hostname: '' } : { alias: '' }),
    }))
    setErrors({})
  }

  const submit = async () => {
    const result = validateSshLinkDraft(draft)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    setSubmitting(true)
    try {
      if (await onSubmit(result.value)) {
        setDraft(sshLinkDraft())
        setErrors({})
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      className="space-y-3 rounded-md border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">Add SSH host link</p>
        <span className="text-[10px] text-muted-foreground">The hub opens the forward</span>
      </div>

      <label className="grid gap-1 text-[11px] font-medium text-foreground">
        Name <span className="font-normal text-muted-foreground">(optional)</span>
        <Input
          value={draft.name}
          onChange={(event) => update({ name: event.target.value })}
          placeholder="Build host"
          spellCheck={false}
          disabled={submitting}
        />
      </label>

      <div>
        <p className="text-[11px] font-medium text-foreground">SSH target</p>
        <div
          role="radiogroup"
          aria-label="SSH target"
          className="mt-1 grid grid-cols-2 gap-1 rounded-md border border-border bg-muted p-1"
        >
          {(
            [
              ['alias', 'SSH config alias'],
              ['hostname', 'Hostname'],
            ] as const
          ).map(([value, label]) => {
            const active = mode === value
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={submitting}
                onClick={() => chooseMode(value)}
                className={`cursor-pointer rounded px-2 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div className="mt-2 grid gap-1">
          {mode === 'alias' ? (
            <label className="grid gap-1 text-[11px] font-medium text-foreground">
              SSH alias
              <Input
                value={draft.alias}
                onChange={(event) => update({ alias: event.target.value })}
                placeholder="build-box"
                spellCheck={false}
                autoCapitalize="off"
                disabled={submitting}
                className="font-mono text-xs"
              />
              <span className="text-[10px] font-normal text-muted-foreground">
                Resolves the host from ~/.ssh/config. Leave user and port blank to use the alias
                defaults.
              </span>
            </label>
          ) : (
            <label className="grid gap-1 text-[11px] font-medium text-foreground">
              Hostname
              <Input
                value={draft.hostname}
                onChange={(event) => update({ hostname: event.target.value })}
                placeholder="build.example.com"
                spellCheck={false}
                autoCapitalize="off"
                disabled={submitting}
                className="font-mono text-xs"
              />
              <span className="text-[10px] font-normal text-muted-foreground">
                A hostname or IP address the hub can reach over SSH.
              </span>
            </label>
          )}
          {errors.target ? <FieldError>{errors.target}</FieldError> : null}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className="grid gap-1 text-[11px] font-medium text-foreground">
          User <span className="font-normal text-muted-foreground">(optional)</span>
          <Input
            value={draft.user}
            onChange={(event) => update({ user: event.target.value })}
            placeholder="jet"
            spellCheck={false}
            autoCapitalize="off"
            disabled={submitting}
            className="font-mono text-xs"
          />
        </label>
        <label className="grid gap-1 text-[11px] font-medium text-foreground">
          SSH port <span className="font-normal text-muted-foreground">(optional)</span>
          <Input
            value={draft.port}
            onChange={(event) => update({ port: event.target.value })}
            placeholder="22"
            inputMode="numeric"
            disabled={submitting}
            className="font-mono text-xs"
          />
          {errors.port ? <FieldError>{errors.port}</FieldError> : null}
        </label>
        <label className="grid gap-1 text-[11px] font-medium text-foreground">
          Remote port
          <Input
            value={draft.remotePort}
            onChange={(event) => update({ remotePort: event.target.value })}
            placeholder="8788"
            inputMode="numeric"
            disabled={submitting}
            className="font-mono text-xs"
          />
          {errors.remotePort ? <FieldError>{errors.remotePort}</FieldError> : null}
        </label>
      </div>
      <p className="text-[10px] text-muted-foreground">
        Default remote port 8788. Adapters on the SSH host reach the hub through this forward.
      </p>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={submitting}>
          {submitting ? 'Adding…' : 'Add link'}
        </Button>
      </div>
    </form>
  )
}

function FieldError({ children }: { children: string }) {
  return <span className="text-[10px] font-normal text-red-700 dark:text-red-300">{children}</span>
}
