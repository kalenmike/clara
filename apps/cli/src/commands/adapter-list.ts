import { isHarnessProtocolOutdated } from '@clara/harness-protocol'
import { ADAPTER_KINDS } from '../adapters/registry.ts'
import {
  adapterEnv,
  adapterRuntimeState,
  readAdapterRecords,
  type AdapterInstallRecord,
  type AdapterRuntimeState,
} from '../adapters/state.ts'
import { readAdapterLiveState, type AdapterLiveState } from '../adapters/live.ts'
import { readContainerLiveState, runDocker } from '../adapters/container.ts'
import { resolvePaths } from '../paths.ts'

export type AdapterListEntry = AdapterInstallRecord & {
  state: AdapterRuntimeState
  live?: AdapterLiveState
  /** The Clara Harness Protocol the adapter last reported in `state.json`. */
  protocolVersion?: number
  /** True when the adapter reports an older protocol than Clara's contract. */
  outdated: boolean
}

/** Installed adapters plus their best-effort process state; reusable by status. */
export function adapterListReport(
  paths: ReturnType<typeof resolvePaths> = resolvePaths()
): AdapterListEntry[] {
  const state = readAdapterRecords(paths)
  return ADAPTER_KINDS.flatMap((kind) => {
    const record = state.adapters[kind]
    if (!record) return []
    const live = record.container
      ? readContainerLiveState(record.container, runDocker)
      : readAdapterLiveState(kind, paths)
    const protocolVersion = live?.protocolVersion
    return [
      {
        ...record,
        state: adapterRuntimeState(kind, {
          env: adapterEnv(paths, kind),
          ...(record.container ? { container: record.container.name } : {}),
        }),
        ...(live ? { live } : {}),
        ...(protocolVersion !== undefined ? { protocolVersion } : {}),
        outdated: live !== undefined && isHarnessProtocolOutdated(protocolVersion),
      },
    ]
  })
}
