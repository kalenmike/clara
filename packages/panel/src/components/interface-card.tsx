import { useState, type ChangeEvent } from 'react'
import { CircleNotchIcon, DesktopIcon, TerminalWindowIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { Input } from '@clara/ui/components/input'
import type {
  ClaraInterfaceAction,
  ClaraInterfaceKind,
  ClaraInterfaceMutationRequest,
  ClaraInterfaceStatus,
} from '@clara/api-contract'
import { formatTimestamp } from '../lib/format.ts'
import {
  buildInterfaceRequest,
  emptyInterfaceDraft,
  interfaceActionLabel,
  interfaceActionPendingLabel,
  interfaceCliCommand,
  interfaceKindDescription,
  interfaceKindTitle,
  interfaceProvenance,
  type InterfaceOptionDraft,
} from '../lib/interfaces.ts'
import { usePeek } from '../lib/peek-context.tsx'
import type { InterfaceFailure, InterfaceFeedback } from '../lib/use-interfaces.ts'
import { ConfirmDialog } from '@clara/ui/patterns/confirm-dialog'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Label } from '@clara/ui/components/label'
import { InlineCode, Text } from '@clara/ui/components/typography'

export function InterfaceCard({
  kind,
  status,
  pending,
  failure,
  feedback,
  onMutate,
}: {
  kind: ClaraInterfaceKind
  status: ClaraInterfaceStatus
  pending?: string
  failure?: InterfaceFailure
  feedback?: InterfaceFeedback
  onMutate: (
    kind: ClaraInterfaceKind,
    action: ClaraInterfaceAction,
    input: ClaraInterfaceMutationRequest
  ) => Promise<boolean>
}) {
  const { redact } = usePeek()
  const [draft, setDraft] = useState<InterfaceOptionDraft>(emptyInterfaceDraft)
  const [confirmAction, setConfirmAction] = useState<ClaraInterfaceAction>()
  const [confirmInput, setConfirmInput] = useState<ClaraInterfaceMutationRequest>()
  const [localError, setLocalError] = useState<string>()
  const title = interfaceKindTitle(kind)
  const Icon = kind === 'desktop' ? DesktopIcon : TerminalWindowIcon
  const cardFailure = failure?.kind === kind ? failure : undefined
  const cardFeedback = feedback?.kind === kind ? feedback : undefined
  const activePending = confirmAction ? pending === `${kind}:${confirmAction}` : false

  const field =
    (name: 'registryId' | 'baseUrl' | 'version' | 'target' | 'binDir') =>
    (event: ChangeEvent<HTMLInputElement>) => {
      setDraft((current) => ({ ...current, [name]: event.target.value }))
    }

  const prepare = (action: ClaraInterfaceAction) => {
    const result = buildInterfaceRequest(action, draft)
    if (!result.ok) {
      setLocalError(result.error)
      return
    }
    setLocalError(undefined)
    setConfirmInput(result.input)
    setConfirmAction(action)
  }

  const confirm = () => {
    if (!confirmAction || !confirmInput) return
    void onMutate(kind, confirmAction, confirmInput).finally(() => {
      setConfirmAction(undefined)
      setConfirmInput(undefined)
    })
  }

  const pendingFor = (action: ClaraInterfaceAction) => pending === `${kind}:${action}`
  const cliHint = cardFailure?.hint
  const installPreview = buildInterfaceRequest('install', draft)
  const previewCommand = installPreview.ok
    ? interfaceCliCommand(kind, 'install', installPreview.input)
    : `clara interfaces ${kind} install`

  return (
    <SectionCard
      as="section"
      title={title}
      description={interfaceKindDescription(kind)}
      icon={<Icon className="size-4" aria-hidden="true" />}
      action={
        status.installed ? (
          <StatusBadge tone="success">
            {status.version ? `v${status.version}` : 'Installed'}
          </StatusBadge>
        ) : (
          <StatusBadge tone="neutral">Not installed</StatusBadge>
        )
      }
      notice={
        cardFailure || localError || cardFeedback ? (
          <div className="space-y-2 px-4 pt-3">
            {cardFeedback ? <Notice tone="success">{redact(cardFeedback.message)}</Notice> : null}
            {localError ? <Notice tone="danger">{redact(localError)}</Notice> : null}
            {cardFailure ? (
              <Notice tone="danger" title="Interface action failed">
                <div className="break-words">{redact(cardFailure.message)}</div>
                {cliHint ? (
                  <div className="mt-2 space-y-1">
                    <Text as="div" variant="caption">
                      Run this command on the hub host instead:
                    </Text>
                    <div className="flex items-start gap-2">
                      <InlineCode className="min-w-0 flex-1 break-all px-1.5 py-1 text-foreground">
                        {redact(cliHint)}
                      </InlineCode>
                      <CopyButton value={cliHint} label="Copy" />
                    </div>
                  </div>
                ) : null}
              </Notice>
            ) : null}
          </div>
        ) : null
      }
    >
      <div className="space-y-1">
        {status.installed ? (
          <div className="min-w-0">
            <KeyValue label="Platform" mono>
              {status.platform ?? '—'}
            </KeyValue>
            <KeyValue label="Path" mono title={status.path}>
              {status.path ? redact(status.path) : '—'}
            </KeyValue>
            {kind === 'tui' ? (
              <KeyValue label="Link" mono title={status.link}>
                {status.link ? redact(status.link) : '—'}
              </KeyValue>
            ) : null}
            <KeyValue label="Installed at">{formatTimestamp(status.installedAt)}</KeyValue>
            <KeyValue label="Provenance" mono title={status.registryUrl}>
              {redact(interfaceProvenance(status))}
            </KeyValue>
          </div>
        ) : null}

        <Disclosure className="mt-3 rounded-popover border border-border">
          <DisclosureSummary className="cursor-pointer px-2.5 py-1.5">
            <Text as="span" variant="caption" weight="medium">
              Options
            </Text>
          </DisclosureSummary>
          <div className="border-t border-border p-2.5">
            <Text variant="micro" tone="muted">
              Set a registry or a base URL, not both. Version and target apply to install only.
            </Text>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <OptionInput
                label="Registry"
                value={draft.registryId}
                onChange={field('registryId')}
                placeholder="official"
              />
              <OptionInput
                label="Base URL"
                value={draft.baseUrl}
                onChange={field('baseUrl')}
                placeholder="https://registry.example/v1"
              />
              <OptionInput
                label="Version"
                value={draft.version}
                onChange={field('version')}
                placeholder="1.2.3"
              />
              <OptionInput
                label="Target"
                value={draft.target}
                onChange={field('target')}
                placeholder="linux-x64"
              />
              <OptionInput
                label="Bin directory"
                value={draft.binDir}
                onChange={field('binDir')}
                placeholder="/home/you/.local/bin"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-3">
              <Label variant="caption" className="flex items-center gap-2 leading-4 font-normal">
                <Checkbox
                  checked={draft.optional}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({ ...current, optional: checked === true }))
                  }
                  disabled={pendingFor('install')}
                  aria-label="Skip if no build exists"
                />
                Skip if no build exists
              </Label>
              <Label variant="caption" className="flex items-center gap-2 leading-4 font-normal">
                <Checkbox
                  checked={draft.purge}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({ ...current, purge: checked === true }))
                  }
                  disabled={pendingFor('uninstall')}
                  aria-label="Uninstall also deletes pairing and cached data"
                />
                Uninstall also deletes pairing and cached data
              </Label>
            </div>
            {status.installed ? (
              <div className="mt-3">
                <ActionButton
                  action="install"
                  label="Reinstall with these options"
                  pending={pending}
                  busy={pendingFor('install')}
                  onClick={prepare}
                />
              </div>
            ) : null}
          </div>
        </Disclosure>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(status.installed ? (['upgrade', 'uninstall'] as const) : (['install'] as const)).map(
            (action) => (
              <ActionButton
                key={action}
                action={action}
                label={interfaceActionLabel(action)}
                pending={pending}
                busy={pendingFor(action)}
                onClick={prepare}
              />
            )
          )}
          {status.installed ? null : (
            <Text as="span" variant="micro" font="mono" tone="muted" className="ml-auto break-all">
              {redact(previewCommand)}
            </Text>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction !== undefined}
        title={confirmAction ? `${interfaceActionLabel(confirmAction)} ${title}?` : ''}
        description={
          confirmAction && confirmInput
            ? confirmDescription(title, confirmAction, confirmInput)
            : ''
        }
        confirmLabel={confirmAction ? interfaceActionLabel(confirmAction) : 'Confirm'}
        pendingLabel={confirmAction ? interfaceActionPendingLabel(confirmAction) : 'Working…'}
        pending={activePending}
        danger={confirmAction === 'uninstall'}
        onOpenChange={(open) => {
          if (!open && !activePending) {
            setConfirmAction(undefined)
            setConfirmInput(undefined)
          }
        }}
        onConfirm={confirm}
      />
    </SectionCard>
  )
}

function ActionButton({
  action,
  label,
  pending,
  busy,
  onClick,
}: {
  action: ClaraInterfaceAction
  label: string
  pending?: string
  busy: boolean
  onClick: (action: ClaraInterfaceAction) => void
}) {
  return (
    <Button
      type="button"
      variant={action === 'uninstall' ? 'destructive' : 'outline'}
      size="xs"
      onClick={() => onClick(action)}
      disabled={pending !== undefined}
    >
      {busy ? <CircleNotchIcon className="size-3 animate-spin" aria-hidden="true" /> : null}
      {label}
    </Button>
  )
}

function OptionInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
  placeholder: string
}) {
  return (
    <Label
      variant="micro"
      className="grid gap-1 leading-4 font-medium tracking-wide text-muted-foreground uppercase"
    >
      {label}
      <Input
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={label}
        className="h-7"
      />
    </Label>
  )
}

function confirmDescription(
  title: string,
  action: ClaraInterfaceAction,
  input: ClaraInterfaceMutationRequest
): string {
  if (action === 'install') {
    const parts = [
      input.registryId ? `from ${input.registryId}` : input.baseUrl ? `from ${input.baseUrl}` : '',
      input.version ? `version ${input.version}` : '',
      input.target ? `target ${input.target}` : '',
      input.binDir ? `bin directory ${input.binDir}` : '',
    ].filter(Boolean)
    return `Install ${title} on the hub machine${parts.length > 0 ? ` ${parts.join(', ')}` : ''}.`
  }
  if (action === 'upgrade') {
    return `Upgrade ${title} to the newest published version on the hub machine.`
  }
  return `Uninstall ${title} from the hub machine${
    input.purge ? ' and remove its pairing and cached app data' : ''
  }.`
}
