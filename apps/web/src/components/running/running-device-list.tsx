import type { ClaraRunningHarness, ClaraRunningTool, ClaraSpace } from '@clara/api-contract'
import {
  type RunningDevice,
  type RunningThreadItem,
  type RunningView,
} from '@/features/running/running-tools'
import { RunningDeviceSection } from './running-device-section'

/** One device-grouped list shared by Local, Remote, and All machine scopes. */
export function RunningDeviceList({
  view,
  devices,
  tools = [],
  threads = [],
  deviceByHarnessID,
  harnesses,
  spacesByID,
  now,
  showEmptyText = false,
}: {
  view: RunningView
  devices: readonly RunningDevice[]
  tools?: readonly ClaraRunningTool[]
  threads?: readonly RunningThreadItem[]
  deviceByHarnessID: ReadonlyMap<string, RunningDevice>
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  now: number
  showEmptyText?: boolean
}) {
  return (
    <div className="space-y-5">
      {devices.map((device) =>
        view === 'threads' ? (
          <RunningDeviceSection
            key={device.key}
            device={device}
            threads={threads.filter((item) => item.device.key === device.key)}
            harnesses={harnesses}
            spacesByID={spacesByID}
            now={now}
            showEmptyText={showEmptyText}
          />
        ) : (
          <RunningDeviceSection
            key={device.key}
            device={device}
            tools={tools.filter(
              (tool) => deviceByHarnessID.get(tool.harnessID)?.key === device.key
            )}
            harnesses={harnesses}
            spacesByID={spacesByID}
            now={now}
            showEmptyText={showEmptyText}
          />
        )
      )}
    </div>
  )
}
