import { useEffect, useId, useRef, useState } from 'react'
import { ArrowsClockwiseIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import type { PanelRelayTransport } from '@clara/shared-types'
import { RELAY_TARGET_LOCK_REASON, usePanelCapabilities } from '../lib/capabilities-context.ts'
import { formatTimestamp, sourceLabel } from '../lib/format.ts'
import { getPanelHubClient } from '../lib/hub-api.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { InlineConfirm } from './inline-confirm.tsx'
import { SourceTag } from './panel-widgets.tsx'

const TOKEN_FORMAT_ERROR =
  'The relay token must be at least 32 characters with no spaces or commas. Use the generated value or `openssl rand -base64 32`.'

function invalidToken(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length < 32 || trimmed.length > 512 || /[\s,]/.test(trimmed)
}

export function RelayEditor({
  relay,
  onChanged,
}: {
  relay: PanelRelayTransport
  onChanged: () => void
}) {
  const { masked, redact } = usePeek()
  const { allowRelayTargetEdit } = usePanelCapabilities()
  const targetLocked = !allowRelayTargetEdit
  const tokenErrorId = useId()
  const [url, setUrl] = useState(relay.url ?? '')
  const [agentToken, setAgentToken] = useState('')
  const [pending, setPending] = useState<'save' | 'clear' | 'room'>()
  const [confirmAction, setConfirmAction] = useState<'clear' | 'room' | null>(null)
  const roomTrigger = useRef<HTMLButtonElement>(null)
  const clearTrigger = useRef<HTMLButtonElement>(null)
  const lastConfirm = useRef<'clear' | 'room' | null>(null)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()

  useEffect(() => {
    setUrl(relay.url ?? '')
  }, [relay.url])

  // Closing the inline confirmation returns focus to the button that opened it.
  useEffect(() => {
    if (confirmAction === null) {
      const trigger = lastConfirm.current === 'room' ? roomTrigger : clearTrigger
      if (lastConfirm.current !== null) trigger.current?.focus()
    }
    lastConfirm.current = confirmAction
  }, [confirmAction])

  const urlFromEnv = relay.urlSource === 'env'
  const agentFromEnv = relay.agentTokenSource === 'env'
  const agentTokenInvalid = Boolean(agentToken.trim()) && invalidToken(agentToken)
  const tokenError = agentTokenInvalid ? TOKEN_FORMAT_ERROR : undefined
  const hasPanelValues =
    relay.urlSource === 'file' ||
    relay.roomSource === 'file' ||
    relay.roomSource === 'generated' ||
    relay.agentTokenSource === 'file'
  const hasAgentToken = agentFromEnv || relay.agentTokenConfigured || Boolean(agentToken.trim())
  const replacedAt =
    relay.replacedAt !== undefined
      ? formatTimestamp(new Date(relay.replacedAt).toISOString())
      : undefined
  const canSave =
    Boolean((relay.url ?? '').trim() || url.trim()) &&
    hasAgentToken &&
    !tokenError &&
    (!urlFromEnv || Boolean(agentToken.trim()))

  const save = async () => {
    setPending('save')
    setError(undefined)
    setNotice(undefined)
    try {
      const body: { url?: string; agentToken?: string } = {}
      if (!urlFromEnv) {
        if (!url.trim()) throw new Error('Enter a relay URL')
        body.url = url.trim()
      }
      if (agentToken.trim()) body.agentToken = agentToken.trim()
      if (Object.keys(body).length === 0) {
        throw new Error('Nothing to save')
      }
      await getPanelHubClient().relay.update(body)
      setAgentToken('')
      setNotice('Relay saved. Devices may need to pair again if the room or hub token changed.')
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const clear = async () => {
    setPending('clear')
    setError(undefined)
    setNotice(undefined)
    try {
      await getPanelHubClient().relay.clear()
      setNotice('Panel relay values cleared.')
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
      setConfirmAction(null)
    }
  }

  const regenerate = async () => {
    setPending('room')
    setError(undefined)
    setNotice(undefined)
    try {
      await getPanelHubClient().relay.regenerateRoom()
      setNotice('Relay room regenerated. Pair every device again.')
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
      setConfirmAction(null)
    }
  }

  return (
    <div className="space-y-2 border-t border-border pt-2">
      {targetLocked ? <Notice>{RELAY_TARGET_LOCK_REASON}</Notice> : null}

      {replacedAt ? (
        <Notice>
          Another hub connected to this room at {replacedAt}. Check for a second hub using the same
          token, or rotate the hub token. See the troubleshooting guide, &ldquo;The relay keeps
          saying another hub connected.&rdquo;
        </Notice>
      ) : null}

      {relay.envManaged ? (
        <Notice>
          Environment values take precedence. Fields marked <SourceTag source="environment" /> are
          read-only until the matching variable is removed and the hub service restarts.
        </Notice>
      ) : null}

      <Label variant="caption" className="block leading-4 font-normal">
        <span className="flex items-center justify-between gap-2">
          Relay URL
          {relay.urlSource ? <SourceTag source={sourceLabel(relay.urlSource)} /> : null}
        </span>
        <Input
          type={masked ? 'password' : 'text'}
          autoComplete="off"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          disabled={urlFromEnv || targetLocked || pending !== undefined}
          spellCheck={false}
          placeholder="wss://relay.example"
          className="mt-1 font-mono"
        />
      </Label>

      <Text as="div" variant="caption" className="flex items-end justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span>Room</span>
          <Text as="span" variant="caption" font="mono" className="truncate text-foreground">
            {relay.room ? (masked ? PEEK_MASK : relay.room) : 'Generated on first save'}
          </Text>
          {relay.roomSource ? <SourceTag source={sourceLabel(relay.roomSource)} /> : null}
        </span>
        <Button
          ref={roomTrigger}
          type="button"
          variant="outline"
          size="xs"
          onClick={() => setConfirmAction('room')}
          disabled={!relay.roomRegeneratable || targetLocked || pending !== undefined}
        >
          <ArrowsClockwiseIcon className="size-3" aria-hidden="true" />
          {pending === 'room' ? 'Regenerating…' : 'Regenerate room'}
        </Button>
      </Text>

      <Label variant="caption" className="block leading-4 font-normal">
        <span className="flex items-center justify-between gap-2">
          Hub token
          {relay.agentTokenSource ? (
            <SourceTag source={relay.agentTokenSource === 'env' ? 'environment' : 'encrypted'} />
          ) : null}
        </span>
        <Input
          type="password"
          value={agentToken}
          onChange={(event) => setAgentToken(event.target.value)}
          disabled={agentFromEnv || targetLocked || pending !== undefined}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={agentTokenInvalid || undefined}
          aria-describedby={agentTokenInvalid ? tokenErrorId : undefined}
          placeholder={
            agentFromEnv
              ? 'Provided by the environment'
              : relay.agentTokenConfigured
                ? 'Saved. Leave blank to keep.'
                : 'Required'
          }
          className="mt-1 font-mono"
        />
      </Label>

      <Text variant="micro" tone="muted">
        The token is encrypted on this hub and never shown again. It must match the Worker secret.
        Changing the room or hub token requires every device to pair again.
      </Text>

      {tokenError ? (
        <Notice tone="danger">
          <span id={tokenErrorId}>{redact(tokenError)}</span>
        </Notice>
      ) : null}
      {notice ? <Notice tone="success">{redact(notice)}</Notice> : null}
      {error ? <Notice tone="danger">{redact(error)}</Notice> : null}

      {confirmAction === 'room' ? (
        <InlineConfirm
          title="Regenerate relay room?"
          description="Every paired device must pair again."
          confirmLabel="Regenerate room"
          pendingLabel="Regenerating…"
          pending={pending === 'room'}
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => void regenerate()}
        />
      ) : confirmAction === 'clear' ? (
        <InlineConfirm
          title="Clear panel relay?"
          description="Removes the relay values saved in the panel. Environment values still apply, and devices may need to pair again."
          confirmLabel="Clear panel relay"
          pendingLabel="Clearing…"
          pending={pending === 'clear'}
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => void clear()}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => void save()}
            disabled={!canSave || targetLocked || pending !== undefined}
          >
            {pending === 'save' ? 'Saving…' : 'Save and connect'}
          </Button>
          {hasPanelValues ? (
            <Button
              ref={clearTrigger}
              type="button"
              variant="outline"
              onClick={() => setConfirmAction('clear')}
              disabled={targetLocked || pending !== undefined}
            >
              <TrashIcon className="size-3.5" aria-hidden="true" />
              {pending === 'clear' ? 'Clearing…' : 'Clear panel relay'}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}
