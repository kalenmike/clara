import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraModelFavorite, ClaraModelFavorites } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  modelFavoriteKey,
  modelFavoriteKeys,
  normalizeModelFavorite,
  normalizeModelFavorites,
  withModelFavorite,
} from '@/features/models/model-favorites'

type FavoriteChange = { favorite: ClaraModelFavorite; favorited: boolean }

const MUTATION_KEY = ['model-favorites-change'] as const

/**
 * The hub-owned shared favorite model list. Every picker mount refetches, so
 * it revalidates on open; toggling one triple updates every copy optimistically.
 */
export function useModelFavorites() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: queryKeys.modelFavorites,
    queryFn: () => client!.modelFavorites.get(),
    enabled: Boolean(client),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const favorites = useMemo(
    () => normalizeModelFavorites(query.data?.favorites ?? []),
    [query.data]
  )
  const favoriteKeys = useMemo(() => modelFavoriteKeys(favorites), [favorites])

  const apply = ({ favorite }: FavoriteChange, next: boolean) => {
    queryClient.setQueryData<ClaraModelFavorites>(queryKeys.modelFavorites, (current) =>
      withModelFavorite(current, favorite, next)
    )
  }

  const { mutate } = useMutation({
    mutationKey: MUTATION_KEY,
    mutationFn: ({ favorite, favorited }: FavoriteChange) => {
      if (!client) throw new Error('Not connected')
      return client.modelFavorites.update(favorited ? { add: [favorite] } : { remove: [favorite] })
    },
    onMutate: async (change) => {
      apply(change, change.favorited)
      await queryClient.cancelQueries({ queryKey: queryKeys.modelFavorites })
    },
    onError: (_error, change) => {
      apply(change, !change.favorited)
      toast.error(
        change.favorited
          ? 'Could not add the favorite model'
          : 'Could not remove the favorite model'
      )
    },
    onSettled: () => {
      // Refetching while another toggle is in flight would briefly undo it.
      if (queryClient.isMutating({ mutationKey: MUTATION_KEY }) > 1) return
      void queryClient.invalidateQueries({ queryKey: queryKeys.modelFavorites })
    },
  })

  const toggleFavorite = useCallback(
    (favorite: ClaraModelFavorite) => {
      const normalized = normalizeModelFavorite(favorite)
      const key = modelFavoriteKey(normalized)
      mutate({ favorite: normalized, favorited: !favoriteKeys.has(key) })
    },
    [favoriteKeys, mutate]
  )

  return {
    favorites,
    favoriteKeys,
    pending: query.isPending,
    failed: query.isError,
    hasData: query.data !== undefined,
    refetch: () => {
      void query.refetch()
    },
    toggleFavorite: query.data !== undefined ? toggleFavorite : undefined,
  }
}
