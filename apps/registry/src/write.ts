import { createPublicKey, sign as signBytes, type KeyObject } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, posix, sep } from 'node:path'
import { sha256Hex, type RegistryDocumentRef } from '@clara/registry'

export type WrittenFile = {
  rel: string
  bytes: Buffer
  sha256: string
}

/**
 * Writes the generated v1 tree and remembers each document's exact bytes so a
 * parent reference is always the hash of what was written.
 */
export class RegistryWriter {
  readonly outDir: string
  readonly v1Dir: string
  readonly files = new Map<string, WrittenFile>()

  constructor(outDir: string) {
    this.outDir = outDir
    this.v1Dir = join(outDir, 'v1')
  }

  write(
    rel: string,
    data: string | Uint8Array,
    options: { executable?: boolean } = {}
  ): WrittenFile {
    const safe = assertRelative(rel)
    const path = join(this.v1Dir, safe)
    mkdirSync(dirname(path), { recursive: true })
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data)
    writeFileSync(path, bytes, options.executable ? { mode: 0o755 } : undefined)
    const file = { rel: safe, bytes, sha256: sha256Hex(bytes) }
    this.files.set(safe, file)
    return file
  }

  writeJson(rel: string, value: unknown): WrittenFile {
    return this.write(rel, `${JSON.stringify(value, null, 2)}\n`)
  }

  writeSite(rel: string, data: string | Uint8Array, options: { executable?: boolean } = {}): void {
    const safe = assertRelative(rel)
    const path = join(this.outDir, safe)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data, options.executable ? { mode: 0o755 } : undefined)
  }

  sign(rel: string, key: KeyObject): void {
    const file = this.files.get(assertRelative(rel))
    if (!file) throw new Error(`Cannot sign missing document ${rel}.`)
    this.write(`${file.rel}.sig`, `${signBytes(null, file.bytes, key).toString('base64')}\n`)
  }

  ref(parentRel: string, childRel: string): RegistryDocumentRef {
    const child = this.files.get(assertRelative(childRel))
    if (!child) throw new Error(`Cannot reference missing document ${childRel}.`)
    return { url: relativeUrl(parentRel, child.rel), sha256: child.sha256 }
  }

  has(rel: string): boolean {
    return this.files.has(assertRelative(rel))
  }
}

export function publicKeyBase64(key: KeyObject): string {
  return createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')
}

/** A relative URL from one v1 document to another, e.g. `../../install`. */
export function relativeUrl(parentRel: string, childRel: string): string {
  const parentDir = posix.dirname(parentRel)
  return posix.relative(parentDir === '.' ? '' : parentDir, childRel) || posix.basename(childRel)
}

export function assertRelative(rel: string): string {
  const value = rel.trim()
  if (!value || isAbsolute(value) || value.includes('\\')) {
    throw new Error(`Registry path must be relative: ${rel}`)
  }
  const normalized = normalize(value).split(sep).join('/')
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`Registry path must stay inside the output: ${rel}`)
  }
  return normalized
}
