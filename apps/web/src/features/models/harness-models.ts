import type {
  ClaraHarnessConnection,
  ClaraModel,
  ClaraModelRef,
  ClaraProjectWorkspace,
} from '@clara/api-contract'
import { HARNESS_KINDS, harnessHostSummary, type HarnessKind } from '@clara/shared-types'
import {
  hiddenModelsFor,
  isModelVisible,
  type HiddenModelsState,
} from '@/features/models/visibility'

export type HarnessModelOption = {
  harness: ClaraHarnessConnection
  model: ClaraModel
}

type HarnessModelCatalogs = ReadonlyMap<
  string,
  { data?: readonly ClaraModel[]; isPending: boolean; isError: boolean }
>

type HarnessKindOption = {
  kind: HarnessKind
  label: string
  shortLabel: string
  connections: ClaraHarnessConnection[]
  active: boolean
  enabled: boolean
}

export function adapterLabel(harness: ClaraHarnessConnection): string {
  const host = harnessHostSummary(harness.host)
  return [harness.label, host].filter(Boolean).join(' · ')
}

/**
 * Connections whose adapters can open the given workspaces. A paired harness
 * that went offline still gets a synthetic connection so the picker can show
 * the workspace instead of dropping it.
 */
export function harnessConnectionsForWorkspaces(
  workspaces: readonly ClaraProjectWorkspace[],
  harnesses: readonly ClaraHarnessConnection[]
): ClaraHarnessConnection[] {
  const known = new Map(harnesses.map((harness) => [harness.harnessID, harness]))
  const allowed = new Set(workspaces.map((workspace) => workspace.harnessID))
  const connections: ClaraHarnessConnection[] = []

  for (const workspace of workspaces) {
    const existing = known.get(workspace.harnessID)
    if (existing) {
      if (!connections.some((connection) => connection.harnessID === existing.harnessID)) {
        connections.push(existing)
      }
      continue
    }
    if (connections.some((connection) => connection.harnessID === workspace.harnessID)) continue
    connections.push({
      harnessID: workspace.harnessID,
      kind: workspace.harnessKind,
      label: workspace.harnessLabel,
      online: workspace.online,
      capabilities: {},
      ...(workspace.harnessHost ? { host: workspace.harnessHost } : {}),
    })
  }

  return connections.filter((connection) => allowed.has(connection.harnessID))
}

export function harnessModelSearchValue(option: HarnessModelOption): string {
  return [
    option.model.name,
    option.model.modelID,
    option.model.providerID,
    option.harness.label,
    option.harness.kind,
    harnessHostSummary(option.harness.host),
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * A model's catalog name for a reference carried by a session or message.
 * Falls back to the reference's own id while the catalog is loading or when the
 * model is no longer listed.
 */
export function modelDisplayName(
  models: readonly ClaraModel[] | undefined,
  model: ClaraModelRef
): string {
  return (
    models?.find((item) => item.providerID === model.providerID && item.modelID === model.id)
      ?.name || model.id
  )
}

export function buildHarnessModelOptions({
  harnesses,
  catalogs,
  hidden,
  kind,
}: {
  harnesses: readonly ClaraHarnessConnection[]
  catalogs: HarnessModelCatalogs
  hidden: HiddenModelsState
  kind?: string
}): HarnessModelOption[] {
  const options: HarnessModelOption[] = []
  const seen = new Set<string>()

  for (const harness of harnesses) {
    if (kind && harness.kind !== kind) continue
    const models = catalogs.get(harness.harnessID)?.data ?? []
    const visibility = hiddenModelsFor(hidden, harness.harnessID)
    for (const model of models) {
      if (!isModelVisible(model, visibility)) continue
      const key = `${harness.harnessID}/${model.providerID}/${model.modelID}`
      if (seen.has(key)) continue
      seen.add(key)
      options.push({ harness, model })
    }
  }

  return options
}

/**
 * The three harness buttons. `allowedHarnessIDs` narrows a new thread to the
 * adapters that can own its directory; a live session narrows it to itself.
 */
export function harnessKindOptions({
  harnesses,
  allowedHarnessIDs,
  selectedKind,
}: {
  harnesses: readonly ClaraHarnessConnection[]
  allowedHarnessIDs?: ReadonlySet<string>
  selectedKind?: string
}): HarnessKindOption[] {
  return HARNESS_KINDS.map(({ kind, label, shortLabel }) => {
    const connections = harnesses.filter(
      (harness) =>
        harness.kind === kind &&
        (allowedHarnessIDs ? allowedHarnessIDs.has(harness.harnessID) : true)
    )
    const active = connections.some((harness) => harness.online)
    return {
      kind,
      label,
      shortLabel,
      connections,
      active,
      enabled: active || kind === selectedKind,
    }
  })
}
