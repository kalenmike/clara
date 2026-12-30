import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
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
import { Kbd, Text } from '@clara/ui/components/typography'
import { ModeCard } from '@/components/settings/mode-card'
import { AppCard } from '@/components/settings/app-card'
import { CloseWarningCard } from '@/components/settings/close-warning-card'
import { CostCard } from '@/components/settings/cost-card'
import { ModelsCard } from '@/components/settings/models-card'
import { NotificationsCard } from '@/components/settings/notifications-card'
import { ServerCard } from '@/components/settings/server-card'
import { SettingsFilter } from '@/components/settings/settings-filter'
import { SettingsSearchField } from '@/components/settings/settings-search-field'
import { SettingsSearchResults } from '@/components/settings/settings-search-results'
import { SnoozeCard } from '@/components/settings/snooze-card'
import { AttentionDimCard } from '@/components/settings/attention-dim-card'
import { NavigationSettingsCard } from '@/components/settings/navigation-settings-card'
import { ShortcutHintsCard } from '@/components/settings/shortcut-hints-card'
import { SyncCard } from '@/components/settings/sync-card'
import { ThreadResumeCard } from '@/components/settings/thread-resume-card'
import { ThemeCard } from '@/components/settings/theme-card'
import { VoiceInputCard } from '@/components/settings/voice-input-card'
import { VoiceOutputCard } from '@/components/settings/voice-output-card'
import { WakeWordCard } from '@/components/settings/wake-word-card'
import { YoloCard } from '@/components/settings/yolo-card'
import { useNotificationSettings } from '@/features/notifications/use-notification-settings'
import { revealSetting } from '@/features/settings/reveal-setting'
import {
  buildSettingsIndex,
  searchSettings,
  shortcutAnchor,
  type SettingsSearchEntry,
} from '@/features/settings/search'
import { SETTINGS_SECTIONS, type SettingsTab } from '@/features/settings/sections'
import { SETTINGS_SHORTCUTS } from '@/features/settings/shortcuts'
import { useSimplifySettings } from '@/features/settings/use-simplify-settings'
import { spaceLabel } from '@/features/spaces/space-list'
import { useSpaces } from '@/features/spaces/use-spaces'
import { useColorThemes } from '@/features/theme/use-color-theme'
import { useAppUpdate } from '@/features/updates/app-update'
import { SETTINGS_PATH, SETTINGS_SPACES_PATH, settingsSpacePath } from '@/lib/routes'
import { isDesktop } from '@/lib/runtime'
import { SpacesView } from '@/pages/spaces-page'
import { SpaceView } from '@/pages/space-page'
import { ConnectedProviders } from '@/providers/connected-providers'
import { useSettingsSync } from '@/providers/settings-sync-provider'
import { useIsTouchDevice } from '@/hooks/use-is-touch-device'
import { cn } from '@clara/ui/lib/utils'
import { CheckIcon, CaretDownIcon, KeyboardIcon } from '@phosphor-icons/react'

/** Settings cards get a little more room than the shared card default. */
const SECTION_CLASS = 'min-w-0 space-y-4 *:data-[slot=card]:[--card-spacing:--spacing(5)]'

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
  const { simplified, setSimplified } = useSimplifySettings()
  const { serverEnabled } = useSettingsSync()
  const [tab, setTab] = useState<SettingsTab>('appearance')
  const [query, setQuery] = useState('')
  const pendingAnchor = useRef<string | null>(null)
  const { settings: notifications } = useNotificationSettings()
  const { channel } = useAppUpdate()
  const themes = useColorThemes()
  const spaces = useSpaces().data
  const showSync = serverEnabled
  const tabs = SETTINGS_SECTIONS.filter((item) => {
    if (item.value === 'shortcuts') return !isTouchDevice
    if (item.value === 'sync') return showSync
    return true
  })
  const spacesActive =
    location.pathname === SETTINGS_SPACES_PATH ||
    location.pathname.startsWith(`${SETTINGS_SPACES_PATH}/`)
  const spaceID = spaceIDFromPath(location.pathname)
  const spacesTab =
    SETTINGS_SECTIONS.find((item) => item.value === 'spaces') ?? SETTINGS_SECTIONS[0]
  const activeTab = spacesActive
    ? spacesTab
    : (tabs.find((item) => item.value === tab) ?? tabs[0] ?? SETTINGS_SECTIONS[0])

  const index = useMemo(
    () =>
      buildSettingsIndex({
        isTouchDevice,
        desktopAlerts: !isTouchDevice || notifications.desktop,
        isDesktop,
        installed: channel === 'installer',
        themeNames: themes.map((theme) => theme.label),
        spaces: (spaces ?? []).map((space) => ({ id: space.id, name: spaceLabel(space) })),
      }),
    [channel, isTouchDevice, notifications.desktop, spaces, themes]
  )
  const searching = query.trim().length > 0
  const groups = searching ? searchSettings(query, tabs, index) : []
  const menuTabs = searching ? groups.map((group) => group.section) : tabs

  // Runs after every commit, because leaving the Spaces route or turning
  // Simplify off can render the chosen setting later than the click. The frame
  // delay lets the tab panel mount its content, which takes it one more render.
  useEffect(() => {
    if (!pendingAnchor.current) return
    const frame = requestAnimationFrame(() => {
      if (pendingAnchor.current && revealSetting(pendingAnchor.current)) {
        pendingAnchor.current = null
      }
    })
    return () => cancelAnimationFrame(frame)
  })

  useEffect(() => {
    if (tab === 'sync' && !showSync) setTab('appearance')
  }, [showSync, tab])

  const search = (next: string) => {
    pendingAnchor.current = null
    setQuery(next)
  }

  const selectTab = (value: SettingsTab) => {
    search('')
    if (value === 'spaces') {
      navigate(SETTINGS_SPACES_PATH, { state: location.state })
      return
    }
    setTab(value)
    if (spacesActive) navigate(SETTINGS_PATH, { state: location.state })
  }

  const openEntry = (entry: SettingsSearchEntry) => {
    if (entry.spaceID) {
      search('')
      navigate(settingsSpacePath(entry.spaceID), { state: location.state })
      return
    }
    if (entry.detail && simplified) setSimplified(false)
    selectTab(entry.section)
    pendingAnchor.current = entry.anchor ?? null
  }

  const openFirstResult = () => {
    const first = groups[0]?.entries[0]
    if (first) openEntry(first)
  }

  return (
    <PageShell
      // A new key on a space/list change resets the page scroll, so a card
      // opened from deep in the list starts at its own header rather than
      // halfway down the previous view.
      key={location.pathname}
      title="Settings"
      actions={spacesActive ? undefined : <SettingsFilter />}
      contentClassName="max-w-6xl"
    >
      <Tabs
        orientation="vertical"
        // No section is current while results are showing, so choosing any of
        // them, including the one left behind, closes the search. Manual
        // activation keeps tabbing from the field to the results from doing so.
        value={searching ? '' : activeTab.value}
        activationMode={searching ? 'manual' : 'automatic'}
        onValueChange={(value) => selectTab(value as SettingsTab)}
        className="flex-col gap-4 sm:flex-row lg:gap-8"
      >
        <div className="space-y-3 sm:sticky sm:top-6 sm:w-48 sm:shrink-0 sm:self-start lg:w-56">
          <SettingsSearchField query={query} onQueryChange={search} onSubmit={openFirstResult} />

          {!searching && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-11 w-full justify-between px-3 sm:hidden"
                  aria-label={`Settings section: ${activeTab.label}`}
                >
                  <span className="flex items-center gap-2.5">
                    <activeTab.icon className="size-4" />
                    {activeTab.label}
                  </span>
                  <CaretDownIcon className="size-4" />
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
                      className={cn(
                        'gap-2.5 px-2.5 py-2.5',
                        active && 'state-selected text-foreground'
                      )}
                    >
                      <item.icon className="size-4" />
                      {item.label}
                      {active && <CheckIcon className="ml-auto size-4" />}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {menuTabs.length > 0 && (
            <TabsList aria-label="Settings sections" className="hidden sm:flex sm:w-full">
              {menuTabs.map((item) => (
                <TabsTrigger
                  key={item.value}
                  value={item.value}
                  icon={<item.icon className="size-4" />}
                >
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          )}
        </div>

        {searching && (
          <SettingsSearchResults
            query={query}
            groups={groups}
            simplified={simplified}
            onOpenSection={selectTab}
            onOpenEntry={openEntry}
          />
        )}

        <TabsContent value="appearance" className={SECTION_CLASS}>
          <ThemeCard />
        </TabsContent>

        <TabsContent value="spaces" className={SECTION_CLASS}>
          {spaceID ? <SpaceView spaceID={spaceID} /> : <SpacesView />}
        </TabsContent>

        <TabsContent value="preferences" className={SECTION_CLASS}>
          <ModeCard />
          <YoloCard />
          <SnoozeCard />
          <ThreadResumeCard />
          <AttentionDimCard />
          <CostCard />
          {isDesktop && <CloseWarningCard />}
        </TabsContent>

        <TabsContent value="voice" className={SECTION_CLASS}>
          <VoiceInputCard />
          <VoiceOutputCard />
          <WakeWordCard />
        </TabsContent>

        <TabsContent value="models" className={SECTION_CLASS}>
          <ModelsCard />
        </TabsContent>

        <TabsContent value="notifications" className={SECTION_CLASS}>
          <NotificationsCard isTouchDevice={isTouchDevice} simplified={simplified} />
        </TabsContent>

        {showSync && (
          <TabsContent value="sync" className={SECTION_CLASS}>
            <SyncCard />
          </TabsContent>
        )}

        {!isTouchDevice && (
          <TabsContent value="shortcuts" className={SECTION_CLASS}>
            <NavigationSettingsCard />
            <ShortcutHintsCard />
            <Card>
              <CardHeader>
                <CardTitle variant="body" className="flex items-center gap-2">
                  <KeyboardIcon className="size-4" /> Keyboard shortcuts
                </CardTitle>
                <CardDescription>
                  Based on the standard keybinds. The leader works anywhere in Clara, including
                  inside text fields, and leaves cut on ctrl+x.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-x-8 gap-y-3.5 sm:grid-cols-2">
                  {SETTINGS_SHORTCUTS.map(([keys, action], index) => (
                    <Text
                      as="div"
                      key={keys}
                      id={shortcutAnchor(index)}
                      variant="caption"
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-muted-foreground">{action}</span>
                      <Kbd className="text-foreground">{keys}</Kbd>
                    </Text>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="advanced" className={SECTION_CLASS}>
          <ServerCard simplified={simplified} />
          <AppCard simplified={simplified} />
        </TabsContent>
      </Tabs>
    </PageShell>
  )
}
