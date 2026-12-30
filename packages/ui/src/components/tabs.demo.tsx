import { BellIcon, GearIcon, InfoIcon, ShieldCheckIcon } from '@phosphor-icons/react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs'

export default function TabsDemo() {
  return (
    <div className="grid gap-6">
      <Tabs defaultValue="overview" className="w-full max-w-md">
        <TabsList>
          <TabsTrigger value="overview" icon={<InfoIcon />}>
            Overview
          </TabsTrigger>
          <TabsTrigger value="activity" icon={<BellIcon />}>
            Activity
          </TabsTrigger>
          <TabsTrigger value="settings" icon={<GearIcon />} aria-label="Settings" />
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="text-body text-muted-foreground">
          Summary of the current thread and its recent runs.
        </TabsContent>
        <TabsContent value="activity" className="text-body text-muted-foreground">
          Latest messages, tool calls, and approvals.
        </TabsContent>
        <TabsContent value="settings" className="text-body text-muted-foreground">
          Notification and retention preferences for this thread.
        </TabsContent>
        <TabsContent value="history" className="text-body text-muted-foreground">
          Previous runs and the changes they made.
        </TabsContent>
      </Tabs>

      <Tabs orientation="vertical" defaultValue="access" className="w-full max-w-56">
        <TabsList aria-label="Security settings">
          <TabsTrigger value="access" icon={<ShieldCheckIcon />}>
            Access
          </TabsTrigger>
          <TabsTrigger value="alerts" icon={<BellIcon />}>
            Alerts
          </TabsTrigger>
          <TabsTrigger value="preferences" icon={<GearIcon />}>
            Preferences
          </TabsTrigger>
          <TabsTrigger value="details" icon={<InfoIcon />}>
            Details
          </TabsTrigger>
        </TabsList>
        <TabsContent value="access" className="text-body text-muted-foreground">
          Devices allowed to connect to this hub.
        </TabsContent>
        <TabsContent value="alerts" className="text-body text-muted-foreground">
          Notifications when a device needs attention.
        </TabsContent>
        <TabsContent value="preferences" className="text-body text-muted-foreground">
          Default behavior for new connections.
        </TabsContent>
        <TabsContent value="details" className="text-body text-muted-foreground">
          Identity and version information for this hub.
        </TabsContent>
      </Tabs>
    </div>
  )
}
