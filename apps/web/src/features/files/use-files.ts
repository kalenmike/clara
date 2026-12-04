import { useQuery } from '@tanstack/react-query'
import type { ClaraFileEntry } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  harnessLocation,
  resolveHarnessID,
  useHarnessScope,
} from '@/features/harness/harness-scope'

/** List one directory under the session's project location. */
export function useFileList(
  directory: string | undefined,
  path: string,
  harnessID?: string,
  enabled = true
) {
  const { client } = useClaraConnection()
  const target = resolveHarnessID(harnessID, useHarnessScope())
  return useQuery({
    queryKey: queryKeys.fileList(directory, path, target),
    queryFn: () =>
      client!.file.list({
        ...harnessLocation(directory, target),
        ...(path ? { path } : {}),
      }),
    enabled: Boolean(client && directory && enabled),
    select: (result) => ({
      entries: result.data,
      truncated: result.truncated === true,
    }),
    staleTime: 10_000,
  })
}

/** Read one text file. Larger files come back truncated by the adapter. */
export function useFileRead(
  directory: string | undefined,
  path: string | undefined,
  harnessID?: string,
  enabled = true
) {
  const { client } = useClaraConnection()
  const target = resolveHarnessID(harnessID, useHarnessScope())
  return useQuery({
    queryKey: queryKeys.fileRead(directory, path ?? '', target),
    queryFn: () => client!.file.read({ ...harnessLocation(directory, target), path: path! }),
    enabled: Boolean(client && directory && path && enabled),
    select: (result) => result.data,
    staleTime: 10_000,
  })
}

/**
 * Search the location with the same endpoint the composer mentions use. The
 * result paths are absolute on some adapters and relative on others, so callers
 * should pass them through `relativeFilePath`.
 */
export function useFileFind(
  directory: string | undefined,
  query: string,
  harnessID?: string,
  enabled = true
) {
  const { client } = useClaraConnection()
  const target = resolveHarnessID(harnessID, useHarnessScope())
  const text = query.trim()
  return useQuery({
    queryKey: queryKeys.fileFind(directory, text, target),
    queryFn: () =>
      client!.file.find({
        ...harnessLocation(directory, target),
        query: text,
        type: 'file',
        limit: 100,
      }),
    enabled: Boolean(client && directory && enabled && text.length > 0),
    select: (result) => result.data,
    staleTime: 10_000,
  })
}

/** Normalize an adapter search hit to a location-relative path. */
export function relativeFilePath(directory: string, path: string): string {
  const root = normalize(directory)
  const candidate = normalize(path)
  if (candidate === root) return ''
  if (candidate.startsWith(`${root}/`)) return candidate.slice(root.length + 1)
  return candidate
}

function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '')
}

export type FileTreeEntry = ClaraFileEntry
