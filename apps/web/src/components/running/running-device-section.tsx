import type { ClaraRunningHarness, ClaraRunningTool, ClaraSpace } from '@clara/api-contract'
import { Card } from '@clara/ui/components/card'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import { RunningToolRow } from '@/components/running/running-tool-row'
import { runningToolContext, type RunningDevice } from '@/features/running/running-tools'

export function RunningDeviceSection({
  device,
  tools,
  harnesses,
  spacesByID,
  now,
  showEmptyText = false,
}: {
  device: RunningDevice
  tools: readonly ClaraRunningTool[]
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  now: number
  showEmptyText?: boolean
}) {
  return (
    <section aria-label={device.hostname} className="space-y-1.5">
      <Card className="gap-0 overflow-hidden py-0">
        <div className="px-4 py-3">
          <HostResourceDevice
            hostname={device.hostname}
            connectionType={device.connectionType}
            status={device.status}
            resources={device.resources}
            now={now}
          />
        </div>
        {tools.length > 0 ? (
          <ul className="divide-y border-t">
            {tools.map((tool) => (
              <RunningToolRow
                key={`${tool.thread.id}:${tool.id}`}
                tool={tool}
                harnesses={harnesses}
                now={now}
                context={runningToolContext(tool, spacesByID)}
              />
            ))}
          </ul>
        ) : null}
      </Card>
      {showEmptyText && tools.length === 0 ? (
        <p className="px-1 text-[11px] text-muted-foreground">
          No running activity on this device.
        </p>
      ) : null}
    </section>
  )
}
