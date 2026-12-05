import type { ClaraThreadMessageAssistant, ClaraThreadMessage } from '@clara/api-contract'
import type { PromptFile } from '@/features/chat/use-chat'
import { selectionTitle } from '@/features/chat/markdown-blocks'
import { isForkableMessage } from '@/features/threads/fork'
import { draftTitleFromText } from '@/features/threads/draft-title'

/** The text Clara can carry into a new draft from a message. */
export function forwardText(message: ClaraThreadMessage): string {
  if (message.type === 'user') return message.text
  if (message.type !== 'assistant') return ''
  return assistantText(message)
}

/** User attachments mapped to the reply window's file shape. */
export function forwardFiles(message: ClaraThreadMessage): PromptFile[] {
  if (message.type !== 'user') return []
  return (message.files ?? []).flatMap((file) => {
    const uri = file.source.type === 'uri' ? file.source.uri : inlineFileURL(file.data, file.mime)
    return uri ? [{ uri, name: file.name }] : []
  })
}

export function canForwardMessage(message: ClaraThreadMessage): boolean {
  if (!isForkableMessage(message)) return false
  return forwardText(message).trim().length > 0 || forwardFiles(message).length > 0
}

/** A short draft title derived from the forwarded content. */
export function forwardTitle(message: ClaraThreadMessage): string {
  const text = forwardText(message)
  return draftTitleFromText(text) || forwardFiles(message)[0]?.name || 'Forwarded message'
}

/** A short draft title for a selected slice of a reply. */
export function forwardTitleFromText(text: string): string {
  return draftTitleFromText(selectionTitle(text)) || 'Forwarded selection'
}

export function assistantText(message: ClaraThreadMessageAssistant): string {
  return message.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n\n')
    .trim()
}

function inlineFileURL(data: string, mime: string): string {
  if (data.startsWith('data:')) return data
  return `data:${mime};base64,${data}`
}
