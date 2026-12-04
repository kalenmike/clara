import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Check, ChevronDown } from 'lucide-react'
import { PageShell } from '@/components/layout/page-shell'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { AgentCard } from '@/components/settings/agent-card'
import { AppCard } from '@/components/settings/app-card'
import { ComposerCard } from '@/components/settings/composer-card'
import { CostCard } from '@/components/settings/cost-card'
import { ModelsCard } from '@/components/settings/models-card'
import { NotificationsCard } from '@/components/settings/notifications-card'
import { ProfileCard } from '@/components/settings/profile-card'
import { ServerCard } from '@/components/settings/server-card'
import { SettingsFilter } from '@/components/settings/settings-filter'
import { SyncCard } from '@/components/settings/sync-card'
import { ThemeCard } from '@/components/settings/theme-card'
import { WordingCard } from '@/components/settings/wording-card'
import { useSimplifySettings } from '@/features/settings/use-simplify-settings'
import { useSessionWording } from '@/features/sessions/use-wording'
import type { SessionWording } from '@/features/sessions/wording'
import { SETTINGS_PATH, SETTINGS_SPACES_PATH } from '@/lib/routes'
import { SpacesView } from '@/pages/spaces-page'
import { SpaceView } from '@/pages/space-page'
import { ConnectedProviders } from '@/providers/connected-providers'
import { useSettingsSync } from '@/providers/settings-sync-provider'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'

type SettingsTab =
  | 'appearance'
  | 'spaces'
  | 'preferences'
  | 'models'
  | 'notifications'
  | 'sync'
  | 'shortcuts'
  | 'advanced'

const SETTINGS_TABS: Array<{ value: SettingsTab; label: string }> = [
  { value: 'appearance', label: 'Appearance' },
  { value: 'spaces', label: 'Spaces' },
  { value: 'preferences', label: 'Preferences' },
  { value: 'models', label: 'Models' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'sync', label: 'Sync' },
  { value: 'shortcuts', label: 'Shortcuts' },
  { value: 'advanced', label: 'Advanced' },
]

function shortcutList(wording: SessionWording): Array<[string, string]> {
  return [
    ['ctrl+x then n', `New ${wording.lowerSingular}`],
    ['ctrl+x then l', `${wording.singular} list`],
    ['ctrl+x then m', 'Model picker'],
    ['ctrl+x then a', 'Agent picker'],
    ['ctrl+x then c', `Compact ${wording.lowerSingular}`],
    ['ctrl+x then s', `${wording.singular} info`],
    ['ctrl+x then g', 'Git changes'],
    ['ctrl+x then `', 'Pair terminal'],
    ['ctrl+x then h', 'Collapse messages'],
    ['ctrl+x then t', 'Toggle light/dark mode'],
    ['ctrl+x then y', 'Copy last reply'],
    ['tab / shift+tab', 'Stage next agent in the message box'],
    ['ctrl+. / ctrl+shift+.', 'Stage next agent from anywhere'],
    ['ctrl+t', 'Stage next model variant'],
    ['shift+enter', 'New line'],
  ]
}

function spaceIDFromPath(pathname: string): string | null {
  if (!pathname.startsWith(`${SETTINGS_SPACES_PATH}/`)) return null
  const raw = pathname.slice(SETTINGS_SPACES_PATH.length + 1).replace(/\/+$/, '')
  if (!raw) return null
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function SettingsPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <SettingsScreen />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function SettingsScreen() {
  const isTouchDevice = useIsTouchDevice()
  const location = useLocation()
  const navigate = useNavigate()
  const { simplified } = useSimplifySettings()
  const { serverEnabled } = useSettingsSync()
  const wording = useSessionWording()
  const [tab, setTab] = useState<SettingsTab>('appearance')
  const shortcuts = isTouchDevice ? [] : shortcutList(wording)
  const showSync = serverEnabled
  const tabs = SETTINGS_TABS.filter((item) => {
    if (item.value === 'shortcuts') return !isTouchDevice
    if (item.value === 'sync') return showSync
    return true
  })
  const spacesActive =
    location.pathname === SETTINGS_SPACES_PATH ||
    location.pathname.startsWith(`${SETTINGS_SPACES_PATH}/`)
  const spaceID = spaceIDFromPath(location.pathname)
  const spacesTab = SETTINGS_TABS.find((item) => item.value === 'spaces') ?? SETTINGS_TABS[0]
  const activeTab = spacesActive
    ? spacesTab
    : (tabs.find((item) => item.value === tab) ?? tabs[0] ?? SETTINGS_TABS[0])

  useEffect(() => {
    if (tab === 'sync' && !showSync) setTab('appearance')
  }, [showSync, tab])

  const selectTab = (value: SettingsTab) => {
    if (value === 'spaces') {
      navigate(SETTINGS_SPACES_PATH)
      return
    }
    setTab(value)
    if (spacesActive) navigate(SETTINGS_PATH)
  }

  return (
    <PageShell
      // A new key on a space/list change resets the page scroll, so a card
      // opened from deep in the list starts at its own header rather than
      // halfway down the previous view.
      key={location.pathname}
      title="Settings"
      description={`Spaces, appearance, preferences, models, notifications,${showSync ? ' sync,' : ''}${isTouchDevice ? '' : ' shortcuts,'} and advanced options.`}
      actions={spacesActive ? undefined : <SettingsFilter />}
      contentClassName="max-w-6xl"
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="w-full justify-between sm:hidden"
            aria-label={`Settings section: ${activeTab.label}`}
          >
            {activeTab.label}
            <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Settings sections</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {tabs.map((item) => {
            const active = item.value === activeTab.value
            return (
              <DropdownMenuItem
                key={item.value}
                onSelect={() => selectTab(item.value)}
                aria-current={active ? 'page' : undefined}
                className={active ? 'bg-accent text-accent-foreground' : undefined}
              >
                {item.label}
                {active && <Check className="ml-auto size-4" />}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <Tabs
        orientation="vertical"
        value={activeTab.value}
        onValueChange={(value) => selectTab(value as SettingsTab)}
        className="gap-4 lg:gap-8"
      >
        <TabsList
          aria-label="Settings sections"
          className="hidden sm:sticky sm:top-6 sm:flex sm:w-40 sm:shrink-0 sm:flex-col sm:items-stretch sm:self-start lg:w-48"
        >
          {tabs.map((item) => (
            <TabsTrigger key={item.value} value={item.value}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="appearance" className="min-w-0 space-y-4">
          <ProfileCard />
          <ThemeCard />
        </TabsContent>

        <TabsContent value="spaces" className="min-w-0 space-y-4">
          {spaceID ? <SpaceView spaceID={spaceID} /> : <SpacesView />}
        </TabsContent>

        <TabsContent value="preferences" className="min-w-0 space-y-4">
          <AgentCard />
          <WordingCard />
          {!isTouchDevice && <ComposerCard />}
          <CostCard />
        </TabsContent>

        <TabsContent value="models" className="min-w-0 space-y-4">
          <ModelsCard />
        </TabsContent>

        <TabsContent value="notifications" className="min-w-0 space-y-4">
          <NotificationsCard isTouchDevice={isTouchDevice} simplified={simplified} />
        </TabsContent>

        {showSync && (
          <TabsContent value="sync" className="min-w-0 space-y-4">
            <SyncCard />
          </TabsContent>
        )}

        {!isTouchDevice && (
          <TabsContent value="shortcuts" className="min-w-0">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Keyboard shortcuts</CardTitle>
                <CardDescription>
                  Based on the standard keybinds. The ctrl+x leader stays off while typing so cut
                  keeps working.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                  {shortcuts.map(([keys, action]) => (
                    <div key={keys} className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-muted-foreground">{action}</span>
                      <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                        {keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="advanced" className="min-w-0 space-y-4">
          <ServerCard simplified={simplified} />
          <AppCard simplified={simplified} />
        </TabsContent>
      </Tabs>
    </PageShell>
  )
}
