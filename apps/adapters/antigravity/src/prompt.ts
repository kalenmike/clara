import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { ClaraThreadInboxUser } from '@clara/api-contract'
import { isRecord, type AcpContentBlock } from './acp/types.ts'

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_TEXT_BYTES = 256 * 1024
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

type PromptFile = { uri: string; mime?: string; name?: string }

export function promptBlocks(text: string, files: unknown[] | undefined): AcpContentBlock[] {
  return [{ type: 'text', text }, ...promptFiles(files).map(fileBlock)]
}

export function filesPayload(
  files: unknown[]
): NonNullable<ClaraThreadInboxUser['payload']['files']> {
  return promptFiles(files).map(({ uri, mime, name }) => ({
    data: '',
    mime: mime ?? 'application/octet-stream',
    source: { type: 'uri', uri },
    ...(name ? { name } : {}),
  }))
}

function promptFiles(files: unknown[] | undefined): PromptFile[] {
  return (files ?? []).flatMap((file) => {
    if (!isRecord(file) || typeof file.uri !== 'string') return []
    return [
      {
        uri: file.uri,
        ...(typeof file.mime === 'string' ? { mime: file.mime } : {}),
        ...(typeof file.name === 'string' ? { name: file.name } : {}),
      },
    ]
  })
}

function fileBlock(file: PromptFile): AcpContentBlock {
  const inline = /^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s.exec(file.uri)
  if (inline?.[1] && inline[2] !== undefined) {
    const [, mimeType, data] = inline
    if (mimeType.startsWith('image/')) return { type: 'image', data, mimeType }
    const uri = `attachment:///${encodeURIComponent(file.name ?? 'file')}`
    return embedded(uri, Buffer.from(data, 'base64'), mimeType)
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(file.uri) && !file.uri.startsWith('file:')) return link(file)

  const path = file.uri.startsWith('file:') ? fileURLToPath(file.uri) : file.uri
  const uri = pathToFileURL(path).href
  const extension = path.split('.').pop()?.toLowerCase() ?? ''
  const image = file.mime?.startsWith('image/') ? file.mime : IMAGE_TYPES[extension]
  try {
    const { size } = statSync(path)
    if (image && size <= MAX_IMAGE_BYTES) {
      return { type: 'image', data: readFileSync(path).toString('base64'), mimeType: image }
    }
    if (file.mime?.startsWith('text/') && size <= MAX_TEXT_BYTES) {
      return embedded(uri, readFileSync(path), file.mime)
    }
  } catch {
    // The agent reports a link it cannot open.
  }
  return link({ ...file, uri, name: file.name ?? basename(path) })
}

function embedded(uri: string, data: Buffer, mimeType: string): AcpContentBlock {
  return {
    type: 'resource',
    resource: { uri, text: data.toString('utf8').slice(0, MAX_TEXT_BYTES), mimeType },
  }
}

function link(file: PromptFile): AcpContentBlock {
  return {
    type: 'resource_link',
    uri: file.uri,
    name: file.name ?? file.uri,
    ...(file.mime ? { mimeType: file.mime } : {}),
  }
}
