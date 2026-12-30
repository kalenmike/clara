/** A pasted file only needs the metadata the composer shows and names. */
export type ClipboardFileLike = {
  readonly name?: string
  readonly type?: string
}

/** One clipboard item; only file items are read. */
export type ClipboardFileItemLike<FileType extends ClipboardFileLike = ClipboardFileLike> = {
  readonly kind?: string
  getAsFile?: (() => FileType | null) | null
}

/** The parts of `DataTransfer` and `ClipboardEvent.clipboardData` the composer needs. */
export type ClipboardDataLike<FileType extends ClipboardFileLike = ClipboardFileLike> = {
  readonly items?: ArrayLike<ClipboardFileItemLike<FileType>> | null
  readonly files?: ArrayLike<FileType> | null
  getData?: ((format: string) => string) | null
}

/** Files and plain text taken from one paste. */
export type ClipboardPaste<FileType extends ClipboardFileLike = ClipboardFileLike> = {
  text: string
  files: FileType[]
}

const EXTENSIONS = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/pjpeg', 'jpg'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
  ['image/svg+xml', 'svg'],
  ['image/bmp', 'bmp'],
  ['image/avif', 'avif'],
  ['image/tiff', 'tiff'],
  ['application/pdf', 'pdf'],
  ['text/plain', 'txt'],
])

function read<T>(access: () => T): T | undefined {
  try {
    return access()
  } catch {
    return undefined
  }
}

function itemFiles<FileType extends ClipboardFileLike>(
  clipboard: ClipboardDataLike<FileType>
): FileType[] {
  const items = read(() => clipboard.items)
  if (!items) return []
  const length = read(() => items.length)
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return []

  const files: FileType[] = []
  for (let index = 0; index < length; index += 1) {
    const item = read(() => items[index])
    if (!item || read(() => item.kind) !== 'file') continue
    const file = read(() => {
      const getAsFile = item.getAsFile
      return typeof getAsFile === 'function' ? getAsFile.call(item) : null
    })
    if (file && !files.includes(file)) files.push(file)
  }
  return files
}

function listedFiles<FileType extends ClipboardFileLike>(
  clipboard: ClipboardDataLike<FileType>
): FileType[] {
  const list = read(() => clipboard.files)
  if (!list) return []
  const length = read(() => list.length)
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return []

  const files: FileType[] = []
  for (let index = 0; index < length; index += 1) {
    const file = read(() => list[index])
    if (file && !files.includes(file)) files.push(file)
  }
  return files
}

function plainText(clipboard: ClipboardDataLike): string {
  const text = read(() => {
    const getData = clipboard.getData
    return typeof getData === 'function' ? getData.call(clipboard, 'text/plain') : undefined
  })
  return typeof text === 'string' ? text : ''
}

/**
 * Extract pasted files and plain text without reading file contents. File
 * items win over the legacy `files` list so a browser exposing both does not
 * attach the same paste twice.
 */
export function extractClipboardPaste<FileType extends ClipboardFileLike>(
  clipboard: ClipboardDataLike<FileType> | null | undefined
): ClipboardPaste<FileType> {
  if (!clipboard) return { text: '', files: [] }
  const fromItems = itemFiles(clipboard)
  return {
    text: plainText(clipboard),
    files: fromItems.length > 0 ? fromItems : listedFiles(clipboard),
  }
}

function normalizedMime(type: string | undefined): string {
  return typeof type === 'string' ? type.split(';', 1)[0].trim().toLowerCase() : ''
}

/**
 * Name a pasted file for display and upload. An explicit filename is kept
 * untouched; an unnamed one gets a readable MIME-based name with a distinct
 * one-based suffix from its zero-based position in the paste.
 */
export function pastedFileName(file: ClipboardFileLike, index = 0): string {
  const name = read(() => file.name)
  if (typeof name === 'string' && name.trim() !== '') return name

  const mime = normalizedMime(read(() => file.type))
  const extension = EXTENSIONS.get(mime)
  const stem = mime.startsWith('image/') ? 'pasted-image' : 'pasted-file'
  const position = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) + 1 : 1
  return extension ? `${stem}-${position}.${extension}` : `${stem}-${position}`
}
