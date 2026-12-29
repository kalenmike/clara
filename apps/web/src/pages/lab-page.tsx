import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LabServiceStatus } from '@clara/api-contract'
import type { ClientControl } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { LabApp, configureLabApi } from '@clara/lab'
import '@clara/lab/styles.css'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import { InlineCode, Text } from '@clara/ui/components/typography'
import { SpinnerIcon } from '@phosphor-icons/react'
import { ConnectionSplash } from '@/components/connect/connection-splash'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import {
  labAvailable,
  labEngineReachable,
  labServiceView,
  readableLabError,
  runLabServiceAction,
  type LabServiceAction,
  type LabServiceView,
} from '@/lib/desktop-lab'

type LabNoticeAction = { kind: LabServiceAction; label: string }

function LabNotice({
  title,
  description,
  detail,
  command,
  action,
  actionError,
  pending,
  onAction,
}: {
  title: string
  description: string
  detail?: string
  command?: string
  action?: LabNoticeAction
  actionError?: string | null
  pending?: boolean
  onAction?: (action: LabServiceAction) => void
}) {
  const busyLabel = action?.kind === 'start' ? 'Starting Clara Lab…' : 'Restarting Clara Lab…'
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-md space-y-4 text-center">
        <div className="space-y-2">
          <Text as="p" weight="medium">
            {title}
          </Text>
          <Text as="p" tone="muted" className="break-words">
            {description}
          </Text>
        </div>
        {detail && (
          <Text as="p" tone="muted" className="break-words">
            {detail}
          </Text>
        )}
        {actionError && (
          <Alert variant="destructive" className="text-left">
            <AlertTitle>Could not update Clara Lab</AlertTitle>
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}
        {action && (
          <Button
            type="button"
            size="sm"
            onClick={() => onAction?.(action.kind)}
            disabled={pending}
          >
            {pending && <SpinnerIcon className="size-4 animate-spin" />}
            {pending ? busyLabel : action.label}
          </Button>
        )}
        {command && (
          <Text as="p" variant="caption" tone="muted">
            Run <InlineCode className="px-1.5 text-foreground">{command}</InlineCode>
          </Text>
        )}
      </div>
    </div>
  )
}

/** Renders the non-ready Lab states: loading, desktop-only, engine-off, and notices. */
export function LabServiceScreen({
  view,
  pending = false,
  actionError = null,
  onAction,
}: {
  view: Exclude<LabServiceView, { kind: 'ready' }>
  pending?: boolean
  actionError?: string | null
  onAction?: (action: LabServiceAction) => void
}) {
  if (view.kind === 'loading') return <ConnectionSplash label="Opening Clara Lab…" />
  if (view.kind === 'desktop-only') {
    return (
      <LabNotice
        title="Clara Lab is unavailable"
        description="Clara Lab is available in Clara Desktop only."
      />
    )
  }
  if (view.kind === 'engine-off') {
    return (
      <LabNotice
        title="Clara Lab needs the engine"
        description="The engine service is off, so Clara Lab cannot start. Start the engine service, then try again."
        command="clara services engine start"
      />
    )
  }
  return (
    <LabNotice
      title={view.title}
      description={view.description}
      detail={view.detail}
      command={view.command}
      action={view.action}
      actionError={actionError}
      pending={pending}
      onAction={onAction}
    />
  )
}

/** Configures the lab transport and mounts LabApp only while the service is ready. */
export function LabSurface({
  view,
  control,
  pending = false,
  actionError = null,
  onAction,
}: {
  view: LabServiceView
  control: Pick<ClientControl, 'fetch'> | null
  pending?: boolean
  actionError?: string | null
  onAction?: (action: LabServiceAction) => void
}) {
  const ready = view.kind === 'ready'

  useEffect(() => {
    if (!ready || !control) return
    configureLabApi({ fetch: control.fetch, basePath: '/v1/lab' })
    return () => configureLabApi(null)
  }, [control, ready])

  if (view.kind === 'ready') return <LabApp />
  return (
    <LabServiceScreen view={view} pending={pending} actionError={actionError} onAction={onAction} />
  )
}

/**
 * Clara Lab at `/lab`. The UI is compiled only into the desktop build. Its
 * server runs next to the engine and is reached through the hub bridge under
 * `/v1/lab`, so the desktop works even when the hub and engine are remote.
 */
export function LabPage() {
  const { client, control, generation, relayStatus } = useClaraConnection()
  const desktop = labAvailable()
  const engineReachable = labEngineReachable(relayStatus)
  const [status, setStatus] = useState<LabServiceStatus | null>(null)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const requestRef = useRef(0)

  const showStatus = useCallback(
    (next: LabServiceStatus) => {
      // Configure the lab transport before LabApp mounts so its first effects
      // never call through an unconfigured module transport.
      if (control && labServiceView({ desktop, engineReachable, status: next }).kind === 'ready') {
        configureLabApi({ fetch: control.fetch, basePath: '/v1/lab' })
      }
      setStatus(next)
    },
    [control, desktop, engineReachable]
  )

  useEffect(() => {
    setActionError(null)
    setPending(false)
    if (!desktop || !engineReachable || !client || !control) {
      requestRef.current += 1
      setStatus(null)
      return
    }

    const request = requestRef.current + 1
    requestRef.current = request
    setStatus(null)
    void client.lab.service().then(
      (next) => {
        if (requestRef.current === request) showStatus(next)
      },
      (cause: unknown) => {
        if (requestRef.current === request) {
          setStatus({
            state: 'error',
            error: readableLabError(cause, 'Could not check the Clara Lab service.'),
            controllable: false,
          })
        }
      }
    )

    return () => {
      if (requestRef.current === request) requestRef.current += 1
    }
  }, [client, control, desktop, engineReachable, generation, showStatus])

  const view = useMemo(
    () => labServiceView({ desktop, engineReachable, status }),
    [desktop, engineReachable, status]
  )

  const handleAction = useCallback(
    (action: LabServiceAction) => {
      if (!client || pending) return
      requestRef.current += 1
      const request = requestRef.current
      setPending(true)
      setActionError(null)
      void runLabServiceAction(client, action)
        .then((next) => {
          if (requestRef.current === request) showStatus(next)
        })
        .catch((cause: unknown) => {
          if (requestRef.current !== request) return
          setActionError(
            readableLabError(
              cause,
              action === 'start' ? 'Could not start Clara Lab.' : 'Could not restart Clara Lab.'
            )
          )
        })
        .finally(() => {
          if (requestRef.current === request) setPending(false)
        })
    },
    [client, pending, showStatus]
  )

  return (
    <FullWindowShell>
      <div className="lab-root min-h-0 flex-1" data-embedded data-clara-lab-surface>
        <LabSurface
          view={view}
          control={control}
          pending={pending}
          actionError={actionError}
          onAction={handleAction}
        />
      </div>
    </FullWindowShell>
  )
}
