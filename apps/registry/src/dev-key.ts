import { createPrivateKey, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEV_SOURCE_ID,
  OFFICIAL_SOURCE_ID,
  createDevRegistrySource,
  defaultRegistryConfig,
  normalizeRegistryBaseUrl,
  readRegistryConfig,
  registryConfigDir,
  writeRegistryConfig,
  type RegistrySource,
} from '@clara/registry'
import { publicKeyBase64 } from './write.ts'

export const DEV_SIGNING_KEY_FILE = 'dev-signing-key.pem'

export type DevSigningKey = {
  path: string
  key: KeyObject
  publicKey: string
}

/** Where the local dev store signing key lives (never served by the store). */
export function devSigningKeyPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(registryConfigDir(env), DEV_SIGNING_KEY_FILE)
}

/** Load one Ed25519 private key from PEM or base64 SPKI/DER text. */
export function loadPrivateKey(value: string, label: string): KeyObject {
  let key: KeyObject
  try {
    key = createPrivateKey(value)
  } catch (cause) {
    throw new Error(`${label} is not a valid private key: ${message(cause)}`, { cause })
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error(`${label} must be an Ed25519 private key.`)
  }
  return key
}

/** Read an existing Ed25519 private key from disk. */
export function readDevSigningKey(path: string): KeyObject {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (cause) {
    throw new Error(`Could not read signing key ${path}: ${message(cause)}`, { cause })
  }
  return loadPrivateKey(text, `Signing key ${path}`)
}

/** Load a persistent dev signing key, creating it on first use. */
export function ensureDevSigningKey(
  options: { path?: string; env?: NodeJS.ProcessEnv } = {}
): DevSigningKey {
  const env = options.env ?? process.env
  const path = options.path ?? devSigningKeyPath(env)
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  let key: KeyObject
  if (existsSync(path)) {
    key = readDevSigningKey(path)
  } else {
    key = generateKeyPairSync('ed25519').privateKey
    const pem = key.export({ type: 'pkcs8', format: 'pem' }).toString()
    writeFileSync(path, pem, { mode: 0o600 })
    chmodSync(path, 0o600)
  }
  return { path, key, publicKey: publicKeyBase64(key) }
}

/**
 * Point the shared CLI `dev` source at this store and trust its signing key.
 * Existing priority, trust, and enabled settings are preserved.
 */
export function configureDevRegistrySource(options: {
  url: string
  publicKey: string
  env?: NodeJS.ProcessEnv
}): { path: string; source: RegistrySource } {
  const env = options.env ?? process.env
  const url = normalizeRegistryBaseUrl(options.url, 'dev store base URL')
  const config = readRegistryConfig({ env })
  if (!config.registries[OFFICIAL_SOURCE_ID]) {
    config.registries[OFFICIAL_SOURCE_ID] = defaultRegistryConfig().registries[OFFICIAL_SOURCE_ID]!
  }
  const existing = config.registries[DEV_SOURCE_ID]
  const source = createDevRegistrySource(url, {
    priority: existing?.priority ?? 1000,
    trusted: existing?.trusted ?? true,
    enabled: existing?.enabled ?? true,
    publicKey: options.publicKey,
  })
  config.registries[DEV_SOURCE_ID] = source
  const path = writeRegistryConfig(config, { env })
  return { path, source: { id: DEV_SOURCE_ID, ...source } }
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
