import type { PromptFile } from './use-chat'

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

/** How the composer should handle a paste after extraction. */
export type ClipboardPasteAction = {
  /** Read and attach the extracted files. */
  attachFiles: boolean
  /** Prevent the browser's default paste insertion. */
  consumeEvent: boolean
}

/**
 * A file-only paste is consumed so the browser does not insert its filename or
 * fallback text. A mixed paste attaches the files and leaves the plain-text
 * insertion to the browser so caret, selection, and undo stay native.
 */
export function clipboardPasteAction(
  paste: Pick<ClipboardPaste, 'files' | 'text'>
): ClipboardPasteAction {
  const hasFiles = paste.files.length > 0
  return {
    attachFiles: hasFiles,
    consumeEvent: hasFiles && paste.text === '',
  }
}

/**
 * Some Linux desktop webviews expose an image clipboard as an empty paste.
 * Only that case needs the desktop shell to read the native clipboard.
 */
export function clipboardPasteNeedsNativeImage(
  paste: Pick<ClipboardPaste, 'files' | 'text'>
): boolean {
  return paste.files.length === 0 && paste.text === ''
}

/** Read result for one attachment batch; unreadable files are reported by name. */
export type PromptFileReadResult = {
  files: PromptFile[]
  failedNames: string[]
}

/**
 * Convert files into prompt attachments, naming each one. A failed read skips
 * that file without rejecting the batch so readable files still attach.
 */
export async function readPromptFiles<FileType extends ClipboardFileLike>(
  files: readonly FileType[],
  readFile: (file: FileType) => Promise<string>
): Promise<PromptFileReadResult> {
  const attachments: PromptFile[] = []
  const failedNames: string[] = []

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]
    if (!file) continue
    const name = pastedFileName(file, index)
    try {
      const uri = await readFile(file)
      attachments.push({ uri, name })
    } catch {
      failedNames.push(name)
    }
  }

  return { files: attachments, failedNames }
}

export type PromptFileFailureNotice = {
  title: string
  description: string
}

/** Build the toast copy for failed reads, or null when every read succeeded. */
export function promptFileFailureNotice(
  failedNames: readonly string[]
): PromptFileFailureNotice | null {
  if (failedNames.length === 0) return null
  if (failedNames.length === 1) {
    return {
      title: 'Could not attach file',
      description: failedNames[0] ?? 'The file could not be read',
    }
  }
  return {
    title: 'Could not attach files',
    description: `${failedNames.length} files could not be read: ${failedNames.join(', ')}`,
  }
}

/**
 * Shared attachment path for pasted and paperclipped files: read what can be
 * read, attach the successes, and report only the failed names.
 */
export async function addPromptFiles<FileType extends ClipboardFileLike>(
  files: readonly FileType[],
  readFile: (file: FileType) => Promise<string>,
  attach: (files: PromptFile[]) => void,
  notifyFailure: (notice: PromptFileFailureNotice) => void
): Promise<void> {
  const { files: readable, failedNames } = await readPromptFiles(files, readFile)
  if (readable.length > 0) attach(readable)
  const notice = promptFileFailureNotice(failedNames)
  if (notice) notifyFailure(notice)
}
