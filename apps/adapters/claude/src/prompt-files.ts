import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { readInlineFile } from '@clara/adapter-runtime'
import { AdapterError } from './errors.ts'

type ContentBlock = Exclude<SDKUserMessage['message']['content'], string>[number]

/** A path Claude Code reads itself, or content sent with the prompt. */
export type ClaudePromptFile =
  { type: 'mention'; text: string } | Extract<ContentBlock, { type: 'image' | 'document' }>

type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'

const MAX_TEXT_BYTES = 256 * 1024

export function claudePromptFiles(files: unknown[] | undefined): ClaudePromptFile[] {
  return (files ?? []).flatMap((file) => {
    if (typeof file !== 'object' || file === null) return []
    const { uri, name } = file as { uri?: unknown; name?: unknown }
    if (typeof uri !== 'string') return []
    return [promptFile(uri, typeof name === 'string' ? name : undefined)]
  })
}

function promptFile(uri: string, name: string | undefined): ClaudePromptFile {
  const inline = readInlineFile(uri)
  if (!inline) return { type: 'mention', text: fileMention(uri) }
  const title = name ? { title: name } : {}
  switch (inline.kind) {
    case 'image':
      return {
        type: 'image',
        source: { type: 'base64', media_type: inline.mime as ImageMime, data: inline.data },
      }
    case 'pdf':
      return {
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: inline.data },
        ...title,
      }
    case 'text':
      if (Buffer.byteLength(inline.text) > MAX_TEXT_BYTES) {
        throw new AdapterError(
          400,
          'invalid_request',
          `${name ?? 'A text attachment'} exceeds 256 KiB`
        )
      }
      return {
        type: 'document',
        source: { type: 'text', media_type: 'text/plain', data: inline.text },
        ...title,
      }
    case 'binary':
      throw new AdapterError(
        400,
        'unsupported',
        `Claude Code cannot read ${name ?? 'this attachment'} (${inline.mime}). Attach an image, a PDF, or a text file`
      )
  }
}

function fileMention(uri: string): string {
  try {
    const url = new URL(uri)
    if (url.protocol === 'file:') return `@${decodeURIComponent(url.pathname)}`
    return `@${uri}`
  } catch {
    return `@${uri}`
  }
}
