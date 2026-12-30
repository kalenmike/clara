import type { ClaraPromptFileAttachment } from '@clara/api-contract'

import type { PromptFile } from '@/features/chat/use-chat'

const IMAGE_DATA_URI = /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i
const IMAGE_MIME = /^image\/[a-z0-9.+-]+$/i

function embeddedImage(uri: string): string | undefined {
  return IMAGE_DATA_URI.test(uri) ? uri : undefined
}

/** A composer attachment is previewable when its URI embeds image bytes. */
export function promptFileImageSource(file: Pick<PromptFile, 'uri'>): string | undefined {
  return embeddedImage(file.uri)
}

/** A history attachment is previewable when its recorded content is an image. */
export function messageFileImageSource(
  file: Pick<ClaraPromptFileAttachment, 'data' | 'mime' | 'source'>
): string | undefined {
  if (file.source.type === 'uri') return embeddedImage(file.source.uri)
  const mime = file.mime.trim().toLowerCase()
  if (!file.data || !IMAGE_MIME.test(mime)) return undefined
  return `data:${mime};base64,${file.data}`
}
