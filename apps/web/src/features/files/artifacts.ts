import type { ClaraArtifact, ClaraArtifactContent } from '@clara/api-contract'
import { normalizePath } from '@/lib/path'

/** Image types every supported browser shows. SVG previews as text instead. */
const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const TEXT = /^(?:text\/|image\/svg\+xml$)/

/**
 * What Clara can do with an artifact. An unknown type opens in the viewer,
 * which shows it when it turns out to be text.
 */
export type ArtifactKind = 'text' | 'image' | 'unknown' | 'download'

export function artifactKind({ mime }: Pick<ClaraArtifact, 'mime'>): ArtifactKind {
  if (IMAGES.has(mime)) return 'image'
  if (TEXT.test(mime)) return 'text'
  return mime === 'application/octet-stream' ? 'unknown' : 'download'
}

/** The folder an artifact is in, with the home directory shortened. */
export function artifactFolder(path: string): string {
  const folder = normalizePath(path).replace(/\/[^/]*$/, '') || '/'
  return folder.replace(/^(?:\/home|\/Users|[a-z]:\/Users)\/[^/]+(?=\/|$)/i, '~')
}

export function decodeBase64(content: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(content), (character) => character.charCodeAt(0))
}

/** The bytes of an artifact only when the read already holds the whole file. */
export function completeArtifactBytes(
  content: ClaraArtifactContent
): Uint8Array<ArrayBuffer> | undefined {
  if (content.truncated) return undefined
  return content.encoding === 'base64'
    ? decodeBase64(content.content)
    : new TextEncoder().encode(content.content)
}
