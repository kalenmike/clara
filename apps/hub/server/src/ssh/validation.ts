import type { PanelSshLinkInput } from '@clara/shared-types'
import { PanelControlError } from '../panel/controls.ts'

const SSH_ALIAS = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const HOSTNAME = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/
const SSH_USER = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/
const LINK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const MAX_NAME_LENGTH = 128
const CREATE_FIELDS = ['name', 'alias', 'hostname', 'user', 'port', 'remotePort'] as const
const UPDATE_FIELDS = CREATE_FIELDS

export type ValidatedSshTarget = {
  destination: string
  label: string
  /** Explicit target port; absent for a ~/.ssh/config alias. */
  sshPort?: number
  targetKey: string
}

export type ValidatedSshLinkInput = {
  name: string
  alias?: string
  hostname?: string
  user?: string
  port?: number
  remotePort: number
  target: ValidatedSshTarget
}

export type ValidatedSshLinkUpdate = {
  name?: string
  alias?: string
  hostname?: string
  user?: string
  port?: number
  remotePort?: number
}

export function validateLinkId(value: unknown): string {
  if (typeof value !== 'string' || !LINK_ID.test(value)) {
    throw new PanelControlError(400, 'invalid_ssh_link_id', 'The SSH host link id is invalid')
  }
  return value
}

function validateTargetFields(input: {
  alias?: unknown
  hostname?: unknown
  user?: unknown
  port?: unknown
}): {
  alias?: string
  hostname?: string
  user?: string
  port?: number
  target: ValidatedSshTarget
} {
  const alias = parseAlias(input.alias)
  const hostname = parseHostname(input.hostname)
  const user = parseUser(input.user)
  const port = parsePort(input.port)

  if (alias) {
    return {
      alias,
      ...(hostname ? { hostname } : {}),
      ...(user ? { user } : {}),
      ...(port !== undefined ? { port } : {}),
      target: {
        destination: alias,
        label: alias,
        targetKey: alias.toLowerCase(),
      },
    }
  }

  if (!hostname) {
    throw new PanelControlError(400, 'invalid_ssh_target', 'Enter a valid SSH hostname or IP')
  }
  const bracketed = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname
  const destination = user ? `${user}@${bracketed}` : bracketed
  return {
    ...(hostname ? { hostname } : {}),
    ...(user ? { user } : {}),
    ...(port !== undefined ? { port } : {}),
    target: {
      destination,
      label: destination,
      ...(port !== undefined ? { sshPort: port } : {}),
      targetKey: destination.toLowerCase(),
    },
  }
}

function parseAlias(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') {
    throw new PanelControlError(400, 'invalid_ssh_target', 'The SSH host alias is invalid')
  }
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (!SSH_ALIAS.test(trimmed)) {
    throw new PanelControlError(400, 'invalid_ssh_target', 'The SSH host alias is invalid')
  }
  return trimmed
}

function parseHostname(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') {
    throw new PanelControlError(400, 'invalid_ssh_target', 'Enter a valid SSH hostname or IP')
  }
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (!HOSTNAME.test(trimmed) || trimmed.startsWith('-')) {
    throw new PanelControlError(400, 'invalid_ssh_target', 'Enter a valid SSH hostname or IP')
  }
  return trimmed
}

function parseUser(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') {
    throw new PanelControlError(400, 'invalid_ssh_target', 'Enter a valid SSH username')
  }
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (!SSH_USER.test(trimmed)) {
    throw new PanelControlError(400, 'invalid_ssh_target', 'Enter a valid SSH username')
  }
  return trimmed
}

function parsePort(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new PanelControlError(400, 'invalid_ssh_target', 'The SSH port must be 1-65535')
  }
  return value
}

function validateRemotePort(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new PanelControlError(400, 'invalid_ssh_port', 'The remote port must be 1-65535')
  }
  return value
}

export function validateSshLinkCreate(value: unknown): ValidatedSshLinkInput {
  const record = requireRecord(value)
  requireKnownFields(record, CREATE_FIELDS)
  const target = validateTargetFields(record)
  const remotePort = validateRemotePort(record.remotePort)
  const name = validateName(record.name, target.alias ?? target.hostname ?? target.target.label)
  return {
    name,
    ...(target.alias ? { alias: target.alias } : {}),
    ...(target.hostname ? { hostname: target.hostname } : {}),
    ...(target.user ? { user: target.user } : {}),
    ...(target.port !== undefined ? { port: target.port } : {}),
    remotePort,
    target: target.target,
  }
}

export function validateSshLinkUpdate(value: unknown): ValidatedSshLinkUpdate {
  const record = requireRecord(value)
  requireKnownFields(record, UPDATE_FIELDS)
  if (Object.keys(record).length === 0) {
    throw new PanelControlError(
      400,
      'invalid_body',
      'Provide at least one SSH link field to update'
    )
  }
  const update: ValidatedSshLinkUpdate = {}
  if ('name' in record) {
    update.name = validateName(record.name, 'SSH host')
  }
  if ('alias' in record) {
    update.alias = parseAlias(record.alias) ?? ''
  }
  if ('hostname' in record) {
    update.hostname = parseHostname(record.hostname) ?? ''
  }
  if ('user' in record) {
    update.user = parseUser(record.user) ?? ''
  }
  if ('port' in record) {
    if (record.port === null || record.port === undefined) {
      throw new PanelControlError(400, 'invalid_ssh_target', 'The SSH port must be 1-65535')
    }
    update.port = parsePort(record.port)
  }
  if ('remotePort' in record) {
    update.remotePort = validateRemotePort(record.remotePort)
  }
  return update
}

/** Merge an update over stored input fields and validate the resulting target. */
export function mergeSshLinkUpdate(
  current: {
    name: string
    alias?: string
    hostname?: string
    user?: string
    port?: number
    remotePort: number
  },
  update: ValidatedSshLinkUpdate
): ValidatedSshLinkInput {
  const alias = 'alias' in update ? update.alias || undefined : current.alias
  const hostname = 'hostname' in update ? update.hostname || undefined : current.hostname
  const user = 'user' in update ? update.user || undefined : current.user
  const port = 'port' in update ? update.port : current.port
  const remotePort = update.remotePort ?? current.remotePort
  const name = update.name ?? current.name
  const input: PanelSshLinkInput = {
    name,
    ...(alias ? { alias } : {}),
    ...(hostname ? { hostname } : {}),
    ...(user ? { user } : {}),
    ...(port !== undefined ? { port } : {}),
    remotePort,
  }
  return validateSshLinkCreate(input)
}

export function validateFingerprint(value: unknown): string {
  if (typeof value !== 'string') {
    throw new PanelControlError(400, 'invalid_fingerprint', 'The adapter fingerprint is invalid')
  }
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 256 || /[\s\0]/.test(trimmed)) {
    throw new PanelControlError(400, 'invalid_fingerprint', 'The adapter fingerprint is invalid')
  }
  return trimmed
}

/** Build input-shaped fields from a stored record for validation and merging. */
export function linkFieldsFromStored(record: {
  name: string
  alias?: string
  hostname?: string
  user?: string
  port?: number
  remotePort: number
}): PanelSshLinkInput {
  return {
    name: record.name,
    ...(record.alias ? { alias: record.alias } : {}),
    ...(record.hostname ? { hostname: record.hostname } : {}),
    ...(record.user ? { user: record.user } : {}),
    ...(record.port !== undefined ? { port: record.port } : {}),
    remotePort: record.remotePort,
  }
}

function validateName(value: unknown, fallback: string): string {
  if (value === undefined || value === null) {
    return fallback.length > MAX_NAME_LENGTH ? fallback.slice(0, MAX_NAME_LENGTH) : fallback
  }
  if (typeof value !== 'string') {
    throw new PanelControlError(400, 'invalid_body', 'The SSH link name must be a string')
  }
  const trimmed = value.trim()
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new PanelControlError(
      400,
      'invalid_body',
      `The SSH link name may be at most ${MAX_NAME_LENGTH} characters`
    )
  }
  if (!trimmed) {
    return fallback.length > MAX_NAME_LENGTH ? fallback.slice(0, MAX_NAME_LENGTH) : fallback
  }
  return trimmed
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PanelControlError(400, 'invalid_body', 'The request body must be a JSON object')
  }
  return value as Record<string, unknown>
}

function requireKnownFields(record: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      throw new PanelControlError(400, 'invalid_body', `Unknown field: ${key}`)
    }
  }
}
