import { useMemo } from 'react'
import { useQuery, useQueries } from '@tanstack/react-query'
import type { ClaraModel, ClaraProvider } from '@clara/api-contract'
import { resolveHarnessID, useHarnessScope } from '@/features/harness/harness-scope'
import { harnessKey, queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

function useCatalogHarness(harnessID: string | undefined): string | undefined {
  return resolveHarnessID(harnessID, useHarnessScope())
}

export function useAgents(harnessID?: string, enabled = true) {
  const { client } = useClaraConnection()
  const target = useCatalogHarness(harnessID)
  return useQuery({
    queryKey: queryKeys.agents(target),
    queryFn: () => client!.agent.list({ harnessID: target! }),
    enabled: enabled && Boolean(client && target),
    select: (result) => result.data,
  })
}

export function useModels(harnessID?: string) {
  const { client } = useClaraConnection()
  const target = useCatalogHarness(harnessID)
  return useQuery({
    queryKey: queryKeys.models(target),
    queryFn: () => client!.model.list({ harnessID: target! }),
    enabled: Boolean(client && target),
    select: (result) => result.data,
    staleTime: 60_000,
  })
}

/** One harness's catalog state, used by the settings detail hooks below. */
export type HarnessCatalogResult<T> = {
  data: readonly T[] | undefined
  isPending: boolean
  isError: boolean
  refetch: () => void
}

function catalogMap<T>(
  harnessIDs: readonly string[],
  queries: ReadonlyArray<{
    data?: { data: T[] }
    isPending: boolean
    isError: boolean
    refetch: () => void
  }>
): Map<string, HarnessCatalogResult<T>> {
  const results = new Map<string, HarnessCatalogResult<T>>()
  harnessIDs.forEach((harnessID, index) => {
    const query = queries[index]
    results.set(harnessID, {
      data: query?.data?.data,
      isPending: query?.isPending ?? true,
      isError: query?.isError ?? false,
      refetch: () => void query?.refetch(),
    })
  })
  return results
}

function uniqueHarnesses(harnessIDs: readonly string[]): string[] {
  return [...new Set(harnessIDs)]
}

export function useModelsForHarnessDetails(
  harnessIDs: readonly string[]
): Map<string, HarnessCatalogResult<ClaraModel>> {
  const { client } = useClaraConnection()
  const targets = useMemo(() => uniqueHarnesses(harnessIDs), [harnessIDs])
  const queries = useQueries({
    queries: targets.map((harnessID) => ({
      queryKey: queryKeys.models(harnessID),
      queryFn: () => client!.model.list({ harnessID }),
      enabled: Boolean(client),
      staleTime: 60_000,
    })),
  })
  return catalogMap(targets, queries)
}

export function useProvidersForHarnessDetails(
  harnessIDs: readonly string[]
): Map<string, HarnessCatalogResult<ClaraProvider>> {
  const { client } = useClaraConnection()
  const targets = useMemo(() => uniqueHarnesses(harnessIDs), [harnessIDs])
  const queries = useQueries({
    queries: targets.map((harnessID) => ({
      queryKey: queryKeys.providers(harnessID),
      queryFn: () => client!.provider.list({ harnessID }),
      enabled: Boolean(client),
      staleTime: 60_000,
    })),
  })
  return catalogMap(targets, queries)
}

/** Look up one harness's catalog in a map keyed by `harnessKey`. */
export function modelsForHarness<T>(
  catalogs: ReadonlyMap<string, T | undefined>,
  harnessID: string | undefined
): T | undefined {
  return catalogs.get(harnessKey(harnessID))
}

export function useProviders(harnessID?: string) {
  const { client } = useClaraConnection()
  const target = useCatalogHarness(harnessID)
  return useQuery({
    queryKey: queryKeys.providers(target),
    queryFn: () => client!.provider.list({ harnessID: target! }),
    enabled: Boolean(client && target),
    select: (result) => result.data,
    staleTime: 60_000,
  })
}

export function useCommands(harnessID?: string) {
  const { client } = useClaraConnection()
  const target = useCatalogHarness(harnessID)
  return useQuery({
    queryKey: queryKeys.commands(target),
    queryFn: () => client!.command.list({ harnessID: target! }),
    enabled: Boolean(client && target),
    select: (result) => result.data,
    staleTime: 60_000,
  })
}

export function useSkills(directory: string | undefined, harnessID?: string) {
  const { client } = useClaraConnection()
  const target = useCatalogHarness(harnessID)
  return useQuery({
    queryKey: queryKeys.skills(directory, target),
    queryFn: () => client!.skill.list({ harnessID: target!, location: { directory } }),
    enabled: Boolean(client && target),
    select: (result) => result.data,
    staleTime: 60_000,
  })
}

export function useReferences(directory: string | undefined, harnessID?: string) {
  const { client } = useClaraConnection()
  const target = useCatalogHarness(harnessID)
  return useQuery({
    queryKey: queryKeys.references(directory, target),
    queryFn: () => client!.reference.list({ harnessID: target!, location: { directory } }),
    enabled: Boolean(client && target),
    select: (result) => result.data,
    staleTime: 60_000,
  })
}
