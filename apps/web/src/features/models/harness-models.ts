import type {
  ClaraHarnessConnection,
  ClaraModel,
  ClaraModelRef,
  ClaraProjectLocation,
} from '@clara/api-contract'
import { HARNESS_KINDS, harnessHostSummary, type HarnessKind } from '@clara/shared-types'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import type { ModelSearchDocument } from '@/features/models/model-search'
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

/** `unreachable` means the adapter is connected but its harness does not answer. */
type HarnessStatus = 'ready' | 'offline' | 'unreachable'

export type HarnessKindOption = {
  kind: HarnessKind
  label: string
  status: HarnessStatus
  connections: ClaraHarnessConnection[]
  /** How many of the connections can take work now. */
  ready: number
}

function harnessStatus(harness: ClaraHarnessConnection): HarnessStatus {
  if (!harness.online) return 'offline'
  return harness.harnessReachable === false ? 'unreachable' : 'ready'
}

export function isHarnessReady(harness: ClaraHarnessConnection): boolean {
  return harnessStatus(harness) === 'ready'
}

export function adapterLabel(harness: ClaraHarnessConnection): string {
  const host = harnessHostSummary(harness.host)
  return [harness.label, host].filter(Boolean).join(' · ')
}

/**
 * Connections whose adapters can open the given locations. A paired harness
 * that went offline still gets a synthetic connection so the picker can show
 * the location instead of dropping it.
 */
export function harnessConnectionsForLocations(
  locations: readonly ClaraProjectLocation[],
  harnesses: readonly ClaraHarnessConnection[]
): ClaraHarnessConnection[] {
  const known = new Map(harnesses.map((harness) => [harness.harnessID, harness]))
  const allowed = new Set(locations.map((location) => location.harnessID))
  const connections: ClaraHarnessConnection[] = []

  for (const location of locations) {
    const existing = known.get(location.harnessID)
    if (existing) {
      if (!connections.some((connection) => connection.harnessID === existing.harnessID)) {
        connections.push(existing)
      }
      continue
    }
    if (connections.some((connection) => connection.harnessID === location.harnessID)) continue
    connections.push({
      harnessID: location.harnessID,
      kind: location.harnessKind,
      label: location.harnessLabel,
      online: location.online,
      capabilities: {},
      ...(location.harnessHost ? { host: location.harnessHost } : {}),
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

/** The fields the explicit picker search ranks and matches one model by. */
export function harnessModelSearchDocument(option: HarnessModelOption): ModelSearchDocument {
  return {
    name: option.model.name,
    modelID: option.model.modelID,
    providerID: option.model.providerID,
    harnessLabel: option.harness.label,
    harnessKind: option.harness.kind,
    host: harnessHostSummary(option.harness.host),
  }
}

/**
 * A model's catalog name for a reference carried by a thread or message.
 * Falls back to the reference's own id while the catalog is loading or when the
 * model is no longer listed.
 */
export function modelDisplayName(
  models: readonly ClaraModel[] | undefined,
  model: ClaraModelRef
): string {
  return resolveCatalogModel(models, model)?.name || model.id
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
 * One option per harness kind that is set up for the target, in the shipped
 * order. Kinds without a connection are left out; a kind is ready when any of
 * its adapters is.
 */
export function harnessKindOptions(
  harnesses: readonly ClaraHarnessConnection[]
): HarnessKindOption[] {
  return HARNESS_KINDS.flatMap(({ kind, label }) => {
    const connections = harnesses.filter((harness) => harness.kind === kind)
    if (connections.length === 0) return []
    const statuses = connections.map(harnessStatus)
    const status = (['ready', 'unreachable', 'offline'] as const).find((item) =>
      statuses.includes(item)
    )!
    return [
      {
        kind,
        label,
        status,
        connections,
        ready: statuses.filter((item) => item === 'ready').length,
      },
    ]
  })
}

/** The option in words: its name, plus why it is unavailable or partly so. */
export function harnessOptionSummary(option: HarnessKindOption): string {
  if (option.status === 'offline') return `${option.label} is offline`
  if (option.status === 'unreachable') return `${option.label} isn’t responding`
  if (option.ready === option.connections.length) return option.label
  return `${option.label} · ${option.ready} of ${option.connections.length} online`
}

/**
 * The filter a picker opens with: the current harness when it is ready, else
 * the only ready one, else every ready harness.
 */
export function defaultHarnessKind(
  options: readonly HarnessKindOption[],
  currentKind: string | undefined
): string | undefined {
  const ready = options.filter((option) => option.status === 'ready')
  if (ready.some((option) => option.kind === currentKind)) return currentKind
  return ready.length === 1 ? ready[0]!.kind : undefined
}
