import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs'

export default function TabsDemo() {
  return (
    <Tabs defaultValue="overview" className="w-full max-w-sm">
      <TabsList>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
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
    </Tabs>
  )
}
