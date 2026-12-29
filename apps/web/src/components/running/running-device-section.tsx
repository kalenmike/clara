import type { ClaraRunningHarness, ClaraRunningTool, ClaraSpace } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Card } from '@clara/ui/components/card'
import { List, Text } from '@clara/ui/components/typography'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import { RunningThreadRow } from '@/components/running/running-thread-row'
import { RunningToolRow } from '@/components/running/running-tool-row'
import {
  runningToolContext,
  type RunningDevice,
  type RunningThreadItem,
} from '@/features/running/running-tools'

export function RunningDeviceSection({
  device,
  tools,
  threads,
  harnesses,
  spacesByID,
  now,
  showEmptyText = false,
}: {
  device: RunningDevice
  tools?: readonly ClaraRunningTool[]
  threads?: readonly RunningThreadItem[]
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  now: number
  showEmptyText?: boolean
}) {
  const rowCount = (tools?.length ?? 0) + (threads?.length ?? 0)
  const emptyText =
    threads !== undefined
      ? 'No running Threads on this device.'
      : 'No running activity on this device.'

  return (
    <section aria-label={device.hostname} className="space-y-1.5">
      <Card className="gap-0 overflow-hidden py-0">
        <div className="px-4 py-3">
          {device.isLocalMachine ? (
            <div className="mb-2">
              <Badge variant="secondary" className="text-[10px]">
                This machine
              </Badge>
            </div>
          ) : null}
          <HostResourceDevice
            hostname={device.hostname}
            connectionType={device.connectionType}
            status={device.status}
            resources={device.resources}
            now={now}
          />
        </div>
        {tools && tools.length > 0 ? (
          <List plain className="divide-y border-t">
            {tools.map((tool) => (
              <RunningToolRow
                key={`${tool.thread.id}:${tool.id}`}
                tool={tool}
                harnesses={harnesses}
                now={now}
                context={runningToolContext(tool, spacesByID)}
              />
            ))}
          </List>
        ) : null}
        {threads && threads.length > 0 ? (
          <List plain className="divide-y border-t">
            {threads.map((item) => (
              <RunningThreadRow
                key={`${item.harnessID}:${item.thread.id}`}
                item={item}
                spacesByID={spacesByID}
                now={now}
              />
            ))}
          </List>
        ) : null}
      </Card>
      {showEmptyText && rowCount === 0 ? (
        <Text as="p" size="tiny" tone="muted" className="px-1">
          {emptyText}
        </Text>
      ) : null}
    </section>
  )
}
