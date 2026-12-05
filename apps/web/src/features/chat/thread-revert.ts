import type {
  ClaraPromptFileAttachment,
  ClaraThreadMessage,
  ClaraThreadMessageUser,
  ClaraThreadRevert,
} from '@clara/api-contract'
import type { PromptFile } from '@/features/chat/use-chat'

/**
 * A staged rollback leaves the removed rows in history until it is committed.
 * Trim them from the view so a reload and a live retraction agree.
 */
export function withoutRevertedMessages(
  messages: readonly ClaraThreadMessage[],
  revert: ClaraThreadRevert | undefined
): ClaraThreadMessage[] {
  if (!revert) return [...messages]
  const index = messages.findIndex((message) => message.id === revert.messageID)
  return index === -1 ? [...messages] : messages.slice(0, index)
}

/** How many loaded messages a replacement at this boundary would remove. */
export function laterMessageCount(
  messages: readonly ClaraThreadMessage[],
  messageID: string
): number {
  const index = messages.findIndex((message) => message.id === messageID)
  return index === -1 ? 0 : messages.length - index - 1
}

/** Rebuild the composer attachments for a prompt that is already in history. */
export function promptFilesFromUserMessage(message: ClaraThreadMessageUser): PromptFile[] {
  return promptFilesFromAttachments(message.files)
}

export function promptFilesFromAttachments(
  files: readonly ClaraPromptFileAttachment[] | undefined
): PromptFile[] {
  if (!files?.length) return []
  return files.flatMap((file) => {
    if (file.source.type === 'uri') {
      return [
        {
          uri: file.source.uri,
          ...(file.name ? { name: file.name } : {}),
          ...(file.description ? { description: file.description } : {}),
        },
      ]
    }
    if (!file.data) return []
    return [
      {
        uri: `data:${file.mime};base64,${file.data}`,
        ...(file.name ? { name: file.name } : {}),
        ...(file.description ? { description: file.description } : {}),
      },
    ]
  })
}
