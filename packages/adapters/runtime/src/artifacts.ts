import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  existsSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Hono } from 'hono'
import {
  CLARA_ARTIFACT_MAX_BYTES,
  type ClaraArtifact,
  type ClaraArtifactContent,
  type ClaraThreadMessage,
} from '@clara/api-contract'
import { AdapterError } from './errors.ts'
import { MAX_READ_BYTES, isTextBuffer, within } from './files.ts'
import { repositoryDirectories } from './thread-worktree.ts'

const MAX_ARTIFACTS = 100
const MAX_PATH_LENGTH = 1_024
/** Timestamps on some filesystems are coarser than a message's. */
const CLOCK_SLACK_MS = 2_000

/** Documents and media, by extension. Only these count when named in prose or a command. */
const VIEWABLE: Record<string, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  html: 'text/html',
  htm: 'text/html',
  csv: 'text/csv',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
}

const PATH_IN_TEXT = new RegExp(
  String.raw`(?<![\w/:.~$})-])~?/[^\s\x60"'<>|()\[\]{}*?,;:\\]+\.(?:${Object.keys(VIEWABLE).join('|')})(?![\w/-]|\.\w)`,
  'gi'
)

const MARKDOWN_LINK =
  /(?<![!\\])\[[^\]\n]+\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'][^\n]*?["'])?\s*\)/g

export type ArtifactSource = {
  /** The whole transcript, in any order. */
  messages: readonly ClaraThreadMessage[]
  directory: string
  /** The linked worktree the thread works in, when it has one. */
  worktree?: string
  /** The harness's own state, such as transcripts and cached tool output. */
  ignore?: (path: string) => boolean
}

type FoundArtifact = ClaraArtifact & { real: string }

/**
 * Explicit project document links and external files named by the thread.
 *
 * The transcript only suggests paths; the disk decides. A path counts when it
 * is a file modified since the thread began, whichever tool named it. That
 * needs no list of tools or output folders to keep up with each harness, and
 * it catches a screenshot that a script made and the agent only read.
 */
function findArtifacts(source: ArtifactSource): FoundArtifact[] {
  const started = source.messages.reduce(
    (earliest, message) => Math.min(earliest, message.time.created),
    Number.POSITIVE_INFINITY
  )
  if (!Number.isFinite(started)) return []

  const roots = projectRoots(source)
  const inProject = (path: string) => roots.some((root) => within(root, path))
  const linked = linkedFiles(source)
  const found = new Map<string, FoundArtifact>()

  for (const path of new Set([...linked, ...mentionedPaths(source.messages)])) {
    if (source.ignore?.(path)) continue
    const published = linked.has(path) && inProject(path)
    if (inProject(path) && !published) continue
    let real
    let info
    try {
      real = realpathSync(path)
      info = statSync(real)
    } catch {
      continue
    }
    if (found.has(real) || !info.isFile() || source.ignore?.(real)) continue
    if (inProject(real) !== published) continue
    if (published && !isViewable(real)) continue
    if (!published && info.mtimeMs < started - CLOCK_SLACK_MS) continue
    found.set(real, {
      id: createHash('sha256').update(real).digest('hex').slice(0, 32),
      name: basename(path),
      path,
      mime: VIEWABLE[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream',
      size: info.size,
      modified: Math.round(info.mtimeMs),
      real,
    })
  }
  return [...found.values()].sort((left, right) => right.modified - left.modified)
}

export function listArtifacts(source: ArtifactSource): {
  data: ClaraArtifact[]
  truncated: boolean
} {
  const found = findArtifacts(source)
  return {
    data: found.slice(0, MAX_ARTIFACTS).map(toArtifact),
    truncated: found.length > MAX_ARTIFACTS,
  }
}

/**
 * Read one artifact by ID. The list is rebuilt on every read, so this opens
 * only what the thread's artifacts are right now and never an arbitrary path.
 * Text comes back as a capped preview; `raw` asks for the file's exact bytes.
 */
export function readArtifact(
  source: ArtifactSource,
  id: string,
  options: { raw?: boolean } = {}
): ClaraArtifactContent {
  const artifact = findArtifacts(source).find((item) => item.id === id)
  if (!artifact) {
    throw new AdapterError(404, 'not_found', 'That artifact no longer exists')
  }

  let descriptor
  try {
    // The path is already resolved, so a link here was swapped in afterwards.
    descriptor = openSync(artifact.real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  } catch {
    throw new AdapterError(403, 'unreadable', 'That artifact could not be read')
  }
  try {
    const info = fstatSync(descriptor)
    if (!info.isFile()) throw new AdapterError(400, 'not_a_file', 'That artifact is not a file')
    const current = {
      ...toArtifact(artifact),
      size: info.size,
      modified: Math.round(info.mtimeMs),
    }

    if (!options.raw) {
      const head = readHead(descriptor, Math.min(info.size, MAX_READ_BYTES))
      const truncated = info.size > MAX_READ_BYTES
      if (isTextBuffer(head, truncated)) {
        return { ...current, encoding: 'utf8', content: head.toString('utf8'), truncated }
      }
    }
    if (info.size > CLARA_ARTIFACT_MAX_BYTES) {
      return { ...current, encoding: 'base64', content: '', truncated: true }
    }
    const content = readHead(descriptor, info.size).toString('base64')
    return { ...current, encoding: 'base64', content, truncated: false }
  } finally {
    closeSync(descriptor)
  }
}

/** The artifact routes, which are the same for every harness. */
export function registerArtifactRoutes(
  app: Hono,
  load: (threadID: string, signal: AbortSignal) => Promise<ArtifactSource>
): void {
  app.get('/harness/v1/threads/:threadID/artifacts', async (c) =>
    c.json(listArtifacts(await load(c.req.param('threadID'), c.req.raw.signal)))
  )
  app.get('/harness/v1/threads/:threadID/artifacts/:artifactID', async (c) => {
    const source = await load(c.req.param('threadID'), c.req.raw.signal)
    const raw = c.req.query('raw') === 'true'
    return c.json({ data: readArtifact(source, c.req.param('artifactID'), { raw }) })
  })
}

/** An explicit assistant link can share an existing document from the project. */
function linkedFiles(source: ArtifactSource): Set<string> {
  const paths = new Set<string>()
  const bases = [source.worktree, source.directory].filter((path) => path !== undefined)
  for (const message of source.messages) {
    if (message.type !== 'assistant') continue
    for (const part of message.content) {
      if (part.type !== 'text') continue
      for (const [, angled, inline] of part.text.matchAll(MARKDOWN_LINK)) {
        const path = documentLink(angled ?? inline)
        if (!path) continue
        if (isAbsolute(path)) {
          paths.add(normalize(path))
          continue
        }
        const candidate = bases
          .map((base) => resolve(base, path))
          .find((target, index) => within(bases[index], target) && existsSync(target))
        if (candidate) paths.add(candidate)
      }
    }
  }
  return paths
}

function documentLink(destination: string): string | undefined {
  try {
    const clean = destination.split(/[?#]/, 1)[0]
    const path = (
      clean.startsWith('file:')
        ? fileURLToPath(clean)
        : decodeURIComponent(clean.replace(/^sandbox:(?=\/)/, ''))
    ).replace(/:\d+(?::\d+)?$/, '')
    if (!path || path.length > MAX_PATH_LENGTH || path.includes('\0') || !isViewable(path)) {
      return undefined
    }
    if (!isAbsolute(path) && (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//'))) {
      return undefined
    }
    return clean.startsWith('//') ? undefined : path
  } catch {
    return undefined
  }
}

function isViewable(path: string): boolean {
  return Object.hasOwn(VIEWABLE, extname(path).slice(1).toLowerCase())
}

/** Every path the agent's side of the transcript names, without judging the tool. */
function mentionedPaths(messages: readonly ClaraThreadMessage[]): Set<string> {
  const paths = new Set<string>()
  const add = (value: string) => {
    if (value.length > MAX_PATH_LENGTH || value.includes('\0')) return
    const path = value.startsWith('~/') ? join(homedir(), value.slice(2)) : value
    if (isAbsolute(path)) paths.add(normalize(path))
  }
  const addFromText = (text: string) => {
    for (const [path] of text.replaceAll('file://', ' ').matchAll(PATH_IN_TEXT)) add(path)
  }
  const addFromInput = (value: unknown): void => {
    if (typeof value === 'string') {
      // A whole field that is a path names a file of any type.
      if (/^~?[\\/][^\n]*$|^[a-z]:[\\/][^\n]*$/i.test(value)) add(value)
      addFromText(value)
    } else if (value && typeof value === 'object') {
      for (const item of Object.values(value)) addFromInput(item)
    }
  }

  for (const message of messages) {
    if (message.type === 'shell') addFromText(message.command)
    if (message.type !== 'assistant') continue
    for (const part of message.content) {
      if (part.type === 'text') addFromText(part.text)
      if (part.type !== 'tool') continue
      if (part.state.status === 'streaming') continue
      addFromInput(part.state.input)
      if (part.state.status !== 'completed') continue
      for (const item of part.state.content) {
        if (item.type !== 'file' || !item.uri.startsWith('file://')) continue
        try {
          add(fileURLToPath(item.uri))
        } catch {
          // A malformed or remote file URL names nothing on this machine.
        }
      }
    }
  }
  return paths
}

/**
 * The directories whose files belong to the Files tree and Git instead. A
 * thread started in the home directory has no project to set apart, and
 * treating home as one would hide everything.
 */
function projectRoots(source: ArtifactSource): string[] {
  const candidates = [source.directory, source.worktree].filter((path) => path !== undefined)
  const roots = new Set<string>()
  const skipped = new Set(['', '/', homedir(), resolved(homedir())])
  for (const path of [...candidates, ...repositoryDirectories(source.directory)]) {
    for (const root of [path, resolved(path)]) {
      if (!skipped.has(root)) roots.add(root)
    }
  }
  return [...roots]
}

function resolved(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

function readHead(descriptor: number, length: number): Buffer {
  const buffer = Buffer.alloc(length)
  let offset = 0
  while (offset < length) {
    const count = readSync(descriptor, buffer, offset, length - offset, offset)
    if (count === 0) break
    offset += count
  }
  return buffer.subarray(0, offset)
}

function toArtifact({ real: _real, ...artifact }: FoundArtifact): ClaraArtifact {
  return artifact
}
