import { useEffect, useState } from 'react'
import { CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import type { PanelRegistrySource, PanelRegistrySourceInput } from '@clara/shared-types'
import {
  isOfficialRegistrySource,
  registrySourceDraft,
  validateRegistrySourceDraft,
  type RegistrySourceDraft,
  type RegistrySourceDraftErrors,
} from '../lib/registry.ts'
import { Toggle } from './panel-widgets.tsx'

export function RegistrySourceDialog({
  open,
  mode,
  source,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  mode: 'create' | 'edit'
  source?: PanelRegistrySource
  onOpenChange: (open: boolean) => void
  onSubmit: (input: PanelRegistrySourceInput) => Promise<void>
}) {
  const [draft, setDraft] = useState<RegistrySourceDraft>(() => registrySourceDraft(source))
  const [errors, setErrors] = useState<RegistrySourceDraftErrors>({})
  const [serverError, setServerError] = useState<string>()
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(registrySourceDraft(source))
    setErrors({})
    setServerError(undefined)
    setPending(false)
  }, [open, source])

  const official = mode === 'edit' && isOfficialRegistrySource(draft.id)
  const update = (patch: Partial<RegistrySourceDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setErrors({})
    setServerError(undefined)
  }

  const submit = async () => {
    const result = validateRegistrySourceDraft(draft, { requireId: mode === 'create' })
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    setPending(true)
    setServerError(undefined)
    try {
      await onSubmit(result.value)
      onOpenChange(false)
    } catch (cause) {
      setServerError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Add a registry source' : 'Edit registry source'}
          </DialogTitle>
          <DialogDescription>
            The hub reads and verifies this source. Higher priority wins when two sources publish
            the same package.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {serverError ? (
            <Text variant="caption" role="alert" className="text-red-700 dark:text-red-300">
              {serverError}
            </Text>
          ) : null}
          <Label variant="caption" className="grid gap-1 leading-4">
            Source id
            <Input
              value={draft.id}
              onChange={(event) => update({ id: event.target.value })}
              placeholder="dev"
              spellCheck={false}
              autoCapitalize="off"
              disabled={mode === 'edit'}
              className="font-mono"
            />
            <Text as="span" variant="micro" tone="muted" weight="normal">
              Lowercase letters, numbers, and dashes. `official` is the hosted source; `dev` is the
              local registry.
            </Text>
            {errors.id ? <FieldError>{errors.id}</FieldError> : null}
          </Label>

          <Label variant="caption" className="grid gap-1 leading-4">
            Registry URL
            <Input
              value={draft.url}
              onChange={(event) => update({ url: event.target.value })}
              placeholder="https://registry.example/v1"
              spellCheck={false}
              inputMode="url"
              className="font-mono"
            />
            {errors.url ? <FieldError>{errors.url}</FieldError> : null}
          </Label>

          <Label variant="caption" className="grid gap-1 leading-4">
            Priority
            <Input
              value={draft.priority}
              onChange={(event) => update({ priority: event.target.value })}
              placeholder="100"
              inputMode="numeric"
              className="w-32 font-mono"
            />
            <Text as="span" variant="micro" tone="muted" weight="normal">
              A higher number wins. The local `dev` source defaults to 1000.
            </Text>
            {errors.priority ? <FieldError>{errors.priority}</FieldError> : null}
          </Label>

          <div className="space-y-1 rounded-popover border border-border p-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Text as="div" variant="caption" weight="medium">
                  Trusted
                </Text>
                <Text as="div" variant="micro" tone="muted">
                  Only a trusted source may shadow the clara provider.
                </Text>
              </div>
              <Toggle
                checked={draft.trusted}
                onChange={() => update({ trusted: !draft.trusted })}
                label="Trust this registry source"
              />
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
              <div>
                <Text as="div" variant="caption" weight="medium">
                  Enabled
                </Text>
                <Text as="div" variant="micro" tone="muted">
                  {official
                    ? 'The official source always stays enabled.'
                    : 'A disabled source is kept but never queried.'}
                </Text>
              </div>
              <Toggle
                checked={draft.enabled}
                onChange={() => {
                  if (!official) update({ enabled: !draft.enabled })
                }}
                label="Enable this registry source"
                disabled={official}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={pending}>
            {pending ? (
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {pending ? 'Saving…' : mode === 'create' ? 'Add source' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function FieldError({ children }: { children: string }) {
  return (
    <Text as="span" variant="micro" weight="normal" className="text-red-700 dark:text-red-300">
      {children}
    </Text>
  )
}
