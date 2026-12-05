import type { ClaraModel, ClaraModelRef } from '@clara/sdk'
import type { Catalog } from '../types.ts'

export function emptyCatalog(harnessID?: string, directory?: string): Catalog {
  return {
    models: [],
    providers: [],
    agents: [],
    commands: [],
    skills: [],
    references: [],
    files: [],
    harnessID,
    directory,
    loaded: false,
  }
}

export function providerName(catalog: Catalog, providerID: string): string {
  return catalog.providers.find((provider) => provider.id === providerID)?.name ?? providerID
}

export function modelName(catalog: Catalog, model: ClaraModelRef | undefined): string | undefined {
  if (!model) return undefined
  const found = catalog.models.find(
    (candidate) =>
      candidate.id === model.id ||
      (candidate.modelID === model.id && candidate.providerID === model.providerID)
  )
  return found?.name ?? model.id
}

export function modelLabel(catalog: Catalog, model: ClaraModel): string {
  const name = `${providerName(catalog, model.providerID)} · ${model.name || model.modelID}`
  return model.status === 'active' ? name : `${name} (${model.status})`
}

export function primaryAgents(catalog: Catalog) {
  return catalog.agents.filter((agent) => !agent.hidden && agent.mode !== 'subagent')
}

export function modelsByProvider(catalog: Catalog): Array<{
  providerID: string
  provider: string
  models: ClaraModel[]
}> {
  const groups = new Map<string, ClaraModel[]>()
  for (const model of catalog.models) {
    if (!model.enabled) continue
    const list = groups.get(model.providerID) ?? []
    list.push(model)
    groups.set(model.providerID, list)
  }
  return [...groups.entries()]
    .map(([providerID, models]) => ({
      providerID,
      provider: providerName(catalog, providerID),
      models: models.sort((left, right) => left.name.localeCompare(right.name)),
    }))
    .sort((left, right) => left.provider.localeCompare(right.provider))
}
