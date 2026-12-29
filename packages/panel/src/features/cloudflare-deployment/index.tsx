import { useState } from 'react'
import { CloudIcon, ArrowsClockwiseIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { formatRelative, formatTimestamp } from '../../lib/format.ts'
import { getPanelHubClient } from '../../lib/hub-api.ts'
import { usePeek } from '../../lib/peek-context.tsx'
import { DeployForm } from './deploy-form.tsx'
import type { CloudflareRelaySlotProps } from './types.ts'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { KeyValue } from '@clara/ui/patterns/key-value'
import { Notice } from '@clara/ui/patterns/notice'
import { Text } from '@clara/ui/components/typography'

export default function CloudflareRelaySlot({ relay, now, onChanged }: CloudflareRelaySlotProps) {
  const cloudflare = relay.cloudflare
  const { redact } = usePeek()
  const [open, setOpen] = useState(false)
  const [forgetting, setForgetting] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [success, setSuccess] = useState<string>()

  if (!cloudflare?.available) return null

  const forget = async () => {
    setForgetting(true)
    setError(undefined)
    try {
      await getPanelHubClient().cloudflare.forget()
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setForgetting(false)
    }
  }

  const closeForm = (warning?: string) => {
    setOpen(false)
    if (warning) {
      setNotice(warning)
      setSuccess(undefined)
    } else {
      setNotice(undefined)
      setSuccess('Relay deployed. Existing devices must pair again to use it.')
    }
  }

  const canDeploy = !cloudflare.envManaged

  return (
    <div className="space-y-2 border-t border-border pt-2" data-clara-cloudflare-deployment="v1">
      {cloudflare.managed ? (
        <>
          <KeyValue label="Cloudflare account">
            {cloudflare.accountName ?? cloudflare.accountId ?? 'Unknown'}
          </KeyValue>
          <KeyValue label="Worker" mono>
            {cloudflare.scriptName ?? '—'}
          </KeyValue>
          {cloudflare.customDomain ? (
            <KeyValue label="Custom domain" mono>
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <span>{cloudflare.customDomain.hostname}</span>
                <Text
                  as="span"
                  variant="micro"
                  weight="medium"
                  className={
                    cloudflare.customDomain.ready
                      ? 'rounded-control bg-emerald-100 px-1.5 py-0.5 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'rounded-control bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }
                >
                  {cloudflare.customDomain.ready ? 'Ready' : 'Certificate pending'}
                </Text>
              </span>
            </KeyValue>
          ) : null}
          {cloudflare.disableWorkersDev ? <KeyValue label="workers.dev">Disabled</KeyValue> : null}
          <KeyValue label="Relay host" mono>
            <span className="inline-flex flex-wrap items-center justify-end gap-2">
              <span>{cloudflare.hostname ?? '—'}</span>
              {cloudflare.hostname ? (
                <CopyButton value={`wss://${cloudflare.hostname}`} label="Copy relay URL" />
              ) : null}
            </span>
          </KeyValue>
          <KeyValue label="Deployed" title={formatTimestamp(cloudflare.deployedAt)}>
            {cloudflare.deployedAt ? formatRelative(cloudflare.deployedAt, now) : '—'}
          </KeyValue>
          <KeyValue label="Health">
            {cloudflare.reachable === false ? 'Deployed, not answering yet' : 'Reachable'}
          </KeyValue>
          <KeyValue label="API token">{cloudflare.tokenStored ? 'Saved' : 'Not saved'}</KeyValue>
        </>
      ) : (
        <Text variant="caption" tone="muted">
          Deploy the relay Worker and its Durable Object to your own Cloudflare account. Clara
          stores the relay hub token on this hub; Cloudflare only forwards encrypted frames.
        </Text>
      )}

      {cloudflare.envManaged ? (
        <Notice tone="warning">
          Relay settings come from the environment. Remove{' '}
          <Text as="span" variant="inherit" font="mono">
            CLARA_RELAY_URL
          </Text>
          ,{' '}
          <Text as="span" variant="inherit" font="mono">
            CLARA_RELAY_ROOM
          </Text>
          , and{' '}
          <Text as="span" variant="inherit" font="mono">
            CLARA_AGENT_TOKEN
          </Text>{' '}
          before deploying from the panel.
        </Notice>
      ) : null}
      {cloudflare.managed && !cloudflare.connected && relay.configured ? (
        <Notice tone="warning">
          The relay URL changed outside this deployment. Deploy again to reconnect it.
        </Notice>
      ) : null}
      {cloudflare.customDomain && !cloudflare.customDomain.ready ? (
        <Notice tone="warning">
          The custom hostname is not answering yet, so the relay stays on the workers.dev hostname.
          Cloudflare can take a few minutes to issue the certificate; deploy again once it is
          active.
        </Notice>
      ) : null}
      {notice ? <Notice tone="warning">{redact(notice)}</Notice> : null}
      {success ? <Notice tone="success">{redact(success)}</Notice> : null}
      {error ? <Notice tone="danger">{redact(error)}</Notice> : null}

      <div className="flex flex-wrap gap-2 pt-1">
        {canDeploy ? (
          <Button
            type="button"
            variant={cloudflare.managed ? 'outline' : 'default'}
            onClick={() => setOpen((value) => !value)}
            disabled={forgetting}
          >
            {cloudflare.managed ? (
              <ArrowsClockwiseIcon className="size-3.5" aria-hidden="true" />
            ) : (
              <CloudIcon className="size-3.5" aria-hidden="true" />
            )}
            {open ? 'Close' : cloudflare.managed ? 'Deploy again' : 'Deploy relay to Cloudflare'}
          </Button>
        ) : null}
        {cloudflare.tokenStored ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void forget()}
            disabled={forgetting}
          >
            <TrashIcon className="size-3.5" aria-hidden="true" />
            {forgetting ? 'Forgetting…' : 'Forget token'}
          </Button>
        ) : null}
      </div>

      {open ? (
        <DeployForm cloudflare={cloudflare} onChanged={onChanged} onClose={closeForm} />
      ) : null}
    </div>
  )
}
