/** An attachment the client embedded in the prompt as a base64 data URL. */
export type InlineFile =
  | { kind: 'image'; mime: string; data: string }
  | { kind: 'pdf'; mime: string; data: string }
  | { kind: 'text'; mime: string; text: string }
  | { kind: 'binary'; mime: string }

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

/**
 * Read a base64 data URL, or return undefined for any other URI. The type comes
 * from the URL itself because the web composer sends only `uri` and `name`.
 */
export function readInlineFile(uri: string): InlineFile | undefined {
  if (!/^data:/i.test(uri)) return undefined
  const comma = uri.indexOf(',')
  const [type, ...parameters] = uri.slice('data:'.length, Math.max(comma, 0)).split(';')
  const mime = type?.trim().toLowerCase() || 'application/octet-stream'
  if (comma < 0 || parameters.at(-1)?.trim().toLowerCase() !== 'base64') {
    return { kind: 'binary', mime }
  }
  const data = uri.slice(comma + 1)
  if (IMAGE_MIMES.has(mime)) return { kind: 'image', mime, data }
  if (mime === 'application/pdf') return { kind: 'pdf', mime, data }
  const text = decodeText(Buffer.from(data, 'base64'))
  return text === undefined ? { kind: 'binary', mime } : { kind: 'text', mime, text }
}

/** Browsers label many source files as octet-stream, so go by the bytes. */
function decodeText(bytes: Buffer): string | undefined {
  if (bytes.includes(0)) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}
