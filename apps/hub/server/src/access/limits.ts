export type PeerRateLimits = {
  framesPerSecond: number
  frameBurst: number
  bytesPerSecond: number
  byteBurst: number
}

export type AccessLimits = {
  client: PeerRateLimits
  adapter: PeerRateLimits
  maxFrameBytes: number
  maxConnectionsPerClient: number
  maxConnectionsPerAdapter: number
  maxRequestsPerClient: number
  maxRequestsPerAdapter: number
  helloWindowMs: number
  maxHellosPerWindow: number
  maxIdentityHellosPerWindow: number
  maxSessions: number
  idleSessionMs: number
  bucketIdleMs: number
}

/**
 * The hub is the authority for every transport. These budgets sit at or above
 * the relay's budgets so relay traffic still meets the relay's tighter outer
 * gate first, while local and future transports get the same backstop.
 */
export const DEFAULT_ACCESS_LIMITS: AccessLimits = {
  client: {
    framesPerSecond: 120,
    frameBurst: 120,
    bytesPerSecond: 2 * 1024 * 1024,
    byteBurst: 4 * 1024 * 1024,
  },
  adapter: {
    framesPerSecond: 1200,
    frameBurst: 1200,
    bytesPerSecond: 8 * 1024 * 1024,
    byteBurst: 16 * 1024 * 1024,
  },
  maxFrameBytes: 2 * 1024 * 1024,
  maxConnectionsPerClient: 64,
  maxConnectionsPerAdapter: 8,
  maxRequestsPerClient: 256,
  maxRequestsPerAdapter: 512,
  helloWindowMs: 10_000,
  maxHellosPerWindow: 10,
  maxIdentityHellosPerWindow: 64,
  maxSessions: 64,
  idleSessionMs: 90_000,
  bucketIdleMs: 10 * 60_000,
}

/**
 * Read the optional JSON override. A malformed or out-of-range value fails
 * closed at startup instead of silently weakening the policy.
 */
export function readAccessLimits(value = process.env.CLARA_ACCESS_LIMITS): AccessLimits {
  if (!value || value.trim() === '') return DEFAULT_ACCESS_LIMITS
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('CLARA_ACCESS_LIMITS must be valid JSON')
  }
  return mergeAccessLimits(parsed)
}

export function mergeAccessLimits(value: unknown): AccessLimits {
  if (!isRecord(value)) {
    throw new Error('CLARA_ACCESS_LIMITS must be a JSON object')
  }

  const limits: AccessLimits = {
    client: { ...DEFAULT_ACCESS_LIMITS.client },
    adapter: { ...DEFAULT_ACCESS_LIMITS.adapter },
    maxFrameBytes: DEFAULT_ACCESS_LIMITS.maxFrameBytes,
    maxConnectionsPerClient: DEFAULT_ACCESS_LIMITS.maxConnectionsPerClient,
    maxConnectionsPerAdapter: DEFAULT_ACCESS_LIMITS.maxConnectionsPerAdapter,
    maxRequestsPerClient: DEFAULT_ACCESS_LIMITS.maxRequestsPerClient,
    maxRequestsPerAdapter: DEFAULT_ACCESS_LIMITS.maxRequestsPerAdapter,
    helloWindowMs: DEFAULT_ACCESS_LIMITS.helloWindowMs,
    maxHellosPerWindow: DEFAULT_ACCESS_LIMITS.maxHellosPerWindow,
    maxIdentityHellosPerWindow: DEFAULT_ACCESS_LIMITS.maxIdentityHellosPerWindow,
    maxSessions: DEFAULT_ACCESS_LIMITS.maxSessions,
    idleSessionMs: DEFAULT_ACCESS_LIMITS.idleSessionMs,
    bucketIdleMs: DEFAULT_ACCESS_LIMITS.bucketIdleMs,
  }

  if (value.client !== undefined) limits.client = mergePeerLimits(value.client, 'client')
  if (value.adapter !== undefined) limits.adapter = mergePeerLimits(value.adapter, 'adapter')

  limits.maxFrameBytes = integer(value.maxFrameBytes, 'maxFrameBytes', limits.maxFrameBytes)
  limits.maxConnectionsPerClient = integer(
    value.maxConnectionsPerClient,
    'maxConnectionsPerClient',
    limits.maxConnectionsPerClient
  )
  limits.maxConnectionsPerAdapter = integer(
    value.maxConnectionsPerAdapter,
    'maxConnectionsPerAdapter',
    limits.maxConnectionsPerAdapter
  )
  limits.maxRequestsPerClient = integer(
    value.maxRequestsPerClient,
    'maxRequestsPerClient',
    limits.maxRequestsPerClient
  )
  limits.maxRequestsPerAdapter = integer(
    value.maxRequestsPerAdapter,
    'maxRequestsPerAdapter',
    limits.maxRequestsPerAdapter
  )
  limits.helloWindowMs = integer(value.helloWindowMs, 'helloWindowMs', limits.helloWindowMs)
  limits.maxHellosPerWindow = integer(
    value.maxHellosPerWindow,
    'maxHellosPerWindow',
    limits.maxHellosPerWindow
  )
  limits.maxIdentityHellosPerWindow = integer(
    value.maxIdentityHellosPerWindow,
    'maxIdentityHellosPerWindow',
    limits.maxIdentityHellosPerWindow
  )
  limits.maxSessions = integer(value.maxSessions, 'maxSessions', limits.maxSessions)
  limits.idleSessionMs = integer(value.idleSessionMs, 'idleSessionMs', limits.idleSessionMs)
  limits.bucketIdleMs = integer(value.bucketIdleMs, 'bucketIdleMs', limits.bucketIdleMs)

  return limits
}

function mergePeerLimits(value: unknown, name: string): PeerRateLimits {
  if (!isRecord(value)) throw new Error(`CLARA_ACCESS_LIMITS.${name} must be an object`)
  const fallback = DEFAULT_ACCESS_LIMITS[name as 'client' | 'adapter']
  return {
    framesPerSecond: integer(
      value.framesPerSecond,
      `${name}.framesPerSecond`,
      fallback.framesPerSecond
    ),
    frameBurst: integer(value.frameBurst, `${name}.frameBurst`, fallback.frameBurst),
    bytesPerSecond: integer(
      value.bytesPerSecond,
      `${name}.bytesPerSecond`,
      fallback.bytesPerSecond
    ),
    byteBurst: integer(value.byteBurst, `${name}.byteBurst`, fallback.byteBurst),
  }
}

function integer(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`CLARA_ACCESS_LIMITS.${name} must be a positive integer`)
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
