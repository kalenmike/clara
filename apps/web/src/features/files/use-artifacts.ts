import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraArtifact, ClaraArtifactContent, ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { saveArtifact } from '@/features/files/artifact-save'
import { artifactKind, completeArtifactBytes, decodeBase64 } from '@/features/files/artifacts'
import { harnessSupports } from '@/features/harness/capabilities'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'

/** Files the thread made outside its project. `supported` is false on an older adapter. */
export function useArtifacts(thread: ClaraThread | undefined) {
  const { client } = useClaraConnection()
  const harness = useHarnesses().data?.find((item) => item.harnessID === thread?.harnessID)
  const supported = harnessSupports(harness, 'files.artifacts')
  const query = useQuery({
    queryKey: queryKeys.artifacts(thread?.id ?? 'none'),
    queryFn: ({ signal }) => client!.thread.artifacts.list({ threadID: thread!.id }, { signal }),
    enabled: Boolean(client && thread && supported),
    staleTime: 10_000,
  })
  return { supported, query }
}

export function useArtifactRead(threadID: string, artifactID: string) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.artifactRead(threadID, artifactID),
    queryFn: ({ signal }) => client!.thread.artifacts.read({ threadID, artifactID }, { signal }),
    enabled: Boolean(client),
    select: (result) => result.data,
    staleTime: 10_000,
  })
}

/** Copy and download, which use the whole file and not the capped preview. */
export function useArtifactActions(threadID: string) {
  const { client } = useClaraConnection()

  const load = useCallback(
    async (artifact: ClaraArtifact) => {
      if (!client) throw new Error('Clara is not connected.')
      const { data } = await client.thread.artifacts.read({
        threadID,
        artifactID: artifact.id,
        raw: true,
      })
      if (data.truncated) throw new Error('This file is too large to transfer.')
      return decodeBase64(data.content)
    },
    [client, threadID]
  )

  const copyPath = useCallback(async (artifact: ClaraArtifact) => {
    try {
      await navigator.clipboard.writeText(artifact.path)
      toast.success('Path copied')
    } catch {
      toast.error('Could not copy to the clipboard.')
    }
  }, [])

  const copyContents = useCallback(
    async (artifact: ClaraArtifact) => {
      try {
        const image = artifactKind(artifact) === 'image'
        const blob = load(artifact).then((bytes) =>
          image ? toPng(bytes, artifact.mime) : new Blob([bytes], { type: 'text/plain' })
        )
        // Safari allows a write only during the click, so it gets the promise.
        await navigator.clipboard.write([
          new ClipboardItem({ [image ? 'image/png' : 'text/plain']: blob }),
        ])
        toast.success(image ? 'Image copied' : 'Contents copied')
      } catch (cause) {
        toast.error('Could not copy this file.', { description: errorMessage(cause) })
      }
    },
    [load]
  )

  const download = useCallback(
    async (artifact: ClaraArtifact, content?: ClaraArtifactContent) => {
      try {
        const result = await saveArtifact({
          name: artifact.name,
          held: content ? completeArtifactBytes(content) : undefined,
          load: () => load(artifact),
        })
        if (result.status === 'ready') {
          toast('Download ready', {
            description: `${artifact.name} is ready to save on this device.`,
            action: { label: 'Save', onClick: result.save },
            duration: 30_000,
          })
        }
      } catch (cause) {
        toast.error('Could not download this file.', { description: errorMessage(cause) })
      }
    },
    [load]
  )

  return { copyPath, copyContents, download }
}

/** Clipboards accept only PNG images. */
async function toPng(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<Blob> {
  const source = new Blob([bytes], { type: mime })
  if (mime === 'image/png') return source
  const bitmap = await createImageBitmap(source)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No image data'))),
      'image/png'
    )
  )
}
