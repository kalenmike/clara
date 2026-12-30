import { useEffect, useMemo } from 'react'
import { WarningCircleIcon, CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import { Toaster } from '@clara/ui/components/sonner'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Heading, Text } from '@clara/ui/components/typography'
import type { PanelSnapshot } from '@clara/shared-types'
import { collectSecrets } from './lib/peek.ts'
import { PeekProvider, usePeek } from './lib/peek-context.tsx'
import { useAgentSnapshot } from './lib/use-agent-snapshot.ts'
import { useLogin, type LoginController } from './lib/use-login.ts'
import { usePanelTab } from './lib/use-panel-tab.ts'
import { useOnboarding } from './lib/use-onboarding.ts'
import { buildHealth, needsAttention, type HealthTone } from './lib/health.ts'
import { buildNotifications } from './lib/notifications.ts'
import { PANEL_TOASTER_ID } from './lib/harness-test-toast.ts'
import type { PanelTab } from './lib/tabs.ts'
import { usePanelCapabilities } from './lib/capabilities-context.ts'
import { AuthScreen } from './components/auth-screen.tsx'
import { PanelUnavailable } from './components/panel-unavailable.tsx'
import { SetupModal } from './components/onboarding/setup-modal.tsx'
import { ClientsView } from './components/views/clients.tsx'
import { ConnectionsView } from './components/views/connections.tsx'
import { HarnessView } from './components/views/harness.tsx'
import { InterfacesView } from './components/views/interfaces.tsx'
import { LogsView } from './components/views/logs.tsx'
import { OverviewView } from './components/views/overview.tsx'
import { PluginsView } from './components/views/plugins.tsx'
import { ThreadsView } from './components/views/threads.tsx'
import { SettingsView } from './components/views/settings.tsx'
import { StoreView } from './components/views/store.tsx'
import { Rail, type RailBadge } from './components/shell/rail.tsx'
import { StatusBar } from './components/shell/status-bar.tsx'
import { TitleBar } from './components/shell/title-bar.tsx'

type SnapshotState = ReturnType<typeof useAgentSnapshot>

export function PanelApp({ initialPairingCode }: { initialPairingCode?: string } = {}) {
  const login = useLogin()
  const authenticated = login.status?.authenticated === true
  const state = useAgentSnapshot({
    enabled: authenticated,
    onUnauthorized: login.invalidate,
  })
  const secrets = useMemo(() => collectSecrets(state.data), [state.data])

  if (login.loading && login.status === undefined) return <LoginLoading />
  if (!authenticated && login.unavailable) {
    return <PanelUnavailable onRetry={() => void login.refresh()} />
  }
  if (!authenticated) return <AuthScreen login={login} />

  return (
    <PeekProvider secrets={secrets}>
      <Panel state={state} login={login} initialPairingCode={initialPairingCode} />
    </PeekProvider>
  )
}

function Panel({
  state,
  login,
  initialPairingCode,
}: {
  state: SnapshotState
  login: LoginController
  initialPairingCode?: string
}) {
  const { data, error, loading, refreshing, updatedAt, now, refresh } = state
  const { redact } = usePeek()
  const { embedded } = usePanelCapabilities()
  const clock = now ?? updatedAt ?? 0
  const [tab, setTab] = usePanelTab()
  const notifications = useMemo(() => buildNotifications(data, error), [data, error])
  const badges = useMemo(
    () => (data ? buildBadges(data, notifications) : {}),
    [data, notifications]
  )
  const onboarding = useOnboarding(data)

  useEffect(() => {
    if (initialPairingCode) setTab('devices')
  }, [initialPairingCode, setTab])

  return (
    <div className={`panel-shell${embedded ? ' is-embedded' : ''}`}>
      {embedded ? null : <TitleBar onLogout={() => void login.logout()} />}

      <Rail active={tab} onSelect={setTab} badges={badges} />

      <main className="panel-workbench">
        {loading && !data ? (
          <div className="panel-view-slot">
            <LoadingState />
          </div>
        ) : data ? (
          <>
            <div className="panel-view-slot" hidden={tab !== 'logs'}>
              <LogsView
                notifications={notifications}
                events={data.events}
                now={clock}
                onSelect={setTab}
              />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'overview'}>
              <OverviewView
                snapshot={data}
                now={clock}
                onChanged={refresh}
                onSelect={setTab}
                onLogout={() => void login.logout()}
              />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'devices'}>
              <HarnessView
                snapshot={data}
                now={clock}
                onChanged={refresh}
                active={tab === 'devices'}
                {...(initialPairingCode ? { initialPairingCode } : {})}
              />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'threads'}>
              <ThreadsView active={tab === 'threads'} now={clock} />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'clients'}>
              <ClientsView snapshot={data} now={clock} onChanged={refresh} />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'store'}>
              <StoreView snapshot={data} now={clock} onChanged={refresh} />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'interfaces'}>
              <InterfacesView active={tab === 'interfaces'} />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'connections'}>
              <ConnectionsView
                snapshot={data}
                now={clock}
                onChanged={refresh}
                active={tab === 'connections'}
              />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'plugins'}>
              <PluginsView snapshot={data} now={clock} onChanged={refresh} />
            </div>
            <div className="panel-view-slot" hidden={tab !== 'settings'}>
              <SettingsView
                snapshot={data}
                now={clock}
                onChanged={refresh}
                setup={onboarding.setup}
                preferences={onboarding.preferences}
                onOpenSetup={onboarding.openSetup}
                onOpenReconfigure={onboarding.openReconfigure}
                onOpenGuide={onboarding.openGuide}
              />
            </div>
          </>
        ) : (
          <div className="panel-view-slot">
            <ErrorState error={error ? redact(error) : undefined} onRetry={refresh} />
          </div>
        )}
      </main>

      <StatusBar data={data} onSelect={setTab} refreshing={refreshing} onRefresh={refresh} />

      {/* Sits just above the status bar. */}
      <Toaster id={PANEL_TOASTER_ID} position="bottom-right" offset={{ bottom: 40, right: 16 }} />

      {data ? (
        <SetupModal
          open={onboarding.open}
          mode={onboarding.mode}
          snapshot={data}
          setup={onboarding.setup}
          now={clock}
          onChanged={refresh}
          onPathChange={onboarding.setPath}
          onClose={onboarding.close}
          onFinish={onboarding.finish}
        />
      ) : null}
    </div>
  )
}

function buildBadges(
  snapshot: PanelSnapshot,
  notifications: ReturnType<typeof buildNotifications>
): Partial<Record<PanelTab, RailBadge>> {
  const health = buildHealth(snapshot)
  const [, local, relay, push] = health
  const attention = health.filter(needsAttention)

  const badges: Partial<Record<PanelTab, RailBadge>> = {}

  if (notifications.length > 0) {
    badges.logs = {
      count: notifications.length,
      tone: notifications.some((item) => item.tone === 'error') ? 'bad' : 'warn',
    }
  }
  if (attention.length > 0) {
    badges.overview = {
      tone: attention.some((item) => item.tone === 'bad') ? 'bad' : 'warn',
    }
  }

  const connectionTone = worstTone(local.tone, relay.tone, push.tone)
  if (connectionTone) badges.connections = { tone: connectionTone }

  return badges
}

function worstTone(...tones: HealthTone[]): RailBadge['tone'] {
  if (tones.includes('bad')) return 'bad'
  if (tones.includes('warn')) return 'warn'
  return undefined
}

function LoginLoading() {
  return (
    <div className="panel-boot" aria-busy="true" aria-label="Checking panel login">
      <Text
        as="div"
        variant="reading"
        weight="semibold"
        className="panel-boot-mark"
        aria-hidden="true"
      >
        C
      </Text>
      <CircleNotchIcon className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
      <Text>Clara hub panel</Text>
    </div>
  )
}

/** The Overview layout, so its content replaces the placeholders in place. */
function LoadingState() {
  return (
    <div className="panel-view" role="status" aria-label="Loading hub status">
      <Skeleton className="h-8 w-36" />
      <div className="panel-health-grid">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="h-24" />
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Skeleton className="h-48 rounded-popover" />
        <Skeleton className="h-48 rounded-popover" />
      </div>
      <Skeleton className="h-48 rounded-popover" />
    </div>
  )
}

function ErrorState({ error, onRetry }: { error?: string; onRetry: () => void }) {
  return (
    <Card asChild>
      <div className="mx-auto mt-10 w-full max-w-lg p-6 text-center">
        <WarningCircleIcon className="mx-auto size-6 text-red-500" aria-hidden="true" />
        <Heading level={2} variant="body" className="mt-3 leading-normal">
          Could not read the hub status
        </Heading>
        <Text variant="caption" tone="muted" className="mt-1">
          {error ?? 'The panel API did not answer.'}
        </Text>
        <Button type="button" variant="outline" onClick={onRetry} className="mt-4">
          <CircleNotchIcon className="size-3.5" aria-hidden="true" />
          Try again
        </Button>
        <Text variant="caption" tone="muted" className="mt-3">
          Make sure the hub service and hub panel are running.
        </Text>
      </div>
    </Card>
  )
}
