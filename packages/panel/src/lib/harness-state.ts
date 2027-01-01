import type { PanelHarness } from '@clara/shared-types'
import { harnessLifecycleDetail } from './harness-lifecycle.ts'

type HarnessStateTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export type HarnessState = {
  key:
    | 'disabled'
    | 'online'
    | 'unreachable'
    | 'paired'
    | 'unpaired'
    | 'forgotten'
    | 'expected'
    | 'offline'
    | 'starting'
    | 'stopping'
    | 'error'
  label: string
  tone: HarnessStateTone
  detail?: string
}

type HarnessStatusInput = Pick<
  PanelHarness,
  | 'online'
  | 'credentialConfigured'
  | 'forgottenAt'
  | 'notifyWhenOffline'
  | 'harnessReachable'
  | 'lifecycle'
>

/**
 * A paired adapter is not the same as a live one, and turning the Harness
 * switch off makes the hub stop proxying even when the adapter process keeps
 * its WebSocket open. An adapter can also stay connected while the harness it
 * fronts is down, so reachability is a separate truth from `online`. When the
 * hub reports a request-aware lifecycle, that state is authoritative; derive
 * one honest label for the card instead of showing persisted flags on their
 * own.
 */
export function harnessState(connection: HarnessStatusInput, enabled: boolean): HarnessState {
  if (connection.forgottenAt) return { key: 'forgotten', label: 'Forgotten', tone: 'neutral' }
  if (!enabled) return { key: 'disabled', label: 'Off', tone: 'neutral' }
  if (connection.lifecycle) {
    const lifecycle = connection.lifecycle
    switch (lifecycle.state) {
      case 'online':
        return { key: 'online', label: 'Online', tone: 'success' }
      case 'offline':
        return { key: 'offline', label: 'Offline', tone: 'neutral' }
      case 'starting':
        return { key: 'starting', label: 'Starting…', tone: 'info' }
      case 'stopping':
        return { key: 'stopping', label: 'Stopping…', tone: 'info' }
      case 'error': {
        const detail = harnessLifecycleDetail(lifecycle)
        return { key: 'error', label: 'Error', tone: 'danger', ...(detail ? { detail } : {}) }
      }
    }
  }
  if (connection.online && connection.harnessReachable === false) {
    return { key: 'unreachable', label: 'Online · Harness unreachable', tone: 'warning' }
  }
  if (connection.online) return { key: 'online', label: 'Online', tone: 'success' }
  if (connection.credentialConfigured && connection.notifyWhenOffline === false) {
    return { key: 'expected', label: 'Expected offline', tone: 'neutral' }
  }
  if (connection.credentialConfigured) {
    return { key: 'paired', label: 'Paired · Offline', tone: 'warning' }
  }
  return { key: 'unpaired', label: 'Not paired', tone: 'warning' }
}

export type HarnessProbeCopy = {
  /** A plain-language summary safe to show as the primary line. */
  title: string
  /** The probe's own message, kept muted as secondary detail. */
  detail?: string
}

/**
 * Probe failures arrive as a code and a transport-shaped message. Lead with
 * what the code means to a person and keep the raw message as secondary detail,
 * so a card never opens with `Transport: Unable to connect… (upstream_error)`.
 */
export function harnessProbeCopy(probe: {
  code?: string
  message?: string
  status?: number
}): HarnessProbeCopy {
  const message = probe.message?.trim() || undefined
  switch (probe.code) {
    case 'timeout':
      return { title: 'The harness did not answer in time.', detail: message }
    case 'auth':
      return { title: "The harness rejected the adapter's credentials.", detail: message }
    case 'http':
      return {
        title: `The harness returned an HTTP error${probe.status ? ` (${probe.status})` : ''}.`,
        detail: message,
      }
    case 'unreachable':
      return { title: 'The adapter could not reach the harness.', detail: message }
    case 'offline':
      return { title: 'The adapter is not connected to the hub.', detail: message }
    case 'disabled':
      return { title: 'Harness access is turned off on the hub.', detail: message }
    case 'unconfigured':
      return { title: 'That harness connection is no longer paired.', detail: message }
    case 'unsupported':
      return { title: 'This harness does not support the health check.', detail: message }
    default:
      return { title: 'The harness health check failed.', detail: message }
  }
}
