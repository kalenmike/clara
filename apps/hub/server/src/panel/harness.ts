import { HARNESS_PROTOCOL_VERSION, isHarnessProtocolOutdated } from '@clara/harness-protocol'
import type { PanelHarness, PanelHarnessState, PanelHarnessTestResult } from '@clara/shared-types'
import type { AdapterLifecycleService } from '../harness/lifecycle-service.ts'
import type { HarnessManager } from '../harness/manager.ts'
import type { HarnessConnection, HarnessProbe } from '../harness/types.ts'

export function toPanelHarness(
  connection: HarnessConnection,
  lifecycle?: Pick<AdapterLifecycleService, 'view'>
): PanelHarness {
  const state = lifecycle?.view(connection)
  return {
    id: connection.id,
    harnessId: connection.harnessId,
    kind: connection.kind,
    label: connection.label,
    transport: connection.transport,
    online: connection.online,
    ...(state ? { lifecycle: state } : {}),
    ...(connection.host ? { host: connection.host } : {}),
    ...(connection.fingerprint ? { fingerprint: connection.fingerprint } : {}),
    ...(connection.adapterVersion ? { adapterVersion: connection.adapterVersion } : {}),
    ...(connection.adapterInstalledAt !== undefined
      ? { adapterInstalledAt: new Date(connection.adapterInstalledAt).toISOString() }
      : {}),
    ...(connection.adapterRegistryId ? { registryId: connection.adapterRegistryId } : {}),
    ...(connection.adapterProvider ? { provider: connection.adapterProvider } : {}),
    ...(connection.adapterSourceUrl ? { sourceUrl: connection.adapterSourceUrl } : {}),
    ...(connection.protocolVersion !== undefined
      ? { protocolVersion: connection.protocolVersion }
      : {}),
    ...(connection.harnessReachable !== undefined
      ? { harnessReachable: connection.harnessReachable }
      : {}),
    ...(connection.harnessError ? { harnessError: connection.harnessError } : {}),
    ...(connection.harnessCheckedAt !== undefined
      ? { harnessCheckedAt: new Date(connection.harnessCheckedAt).toISOString() }
      : {}),
    requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
    outdated: isHarnessProtocolOutdated(connection.protocolVersion),
    notifyWhenOffline: connection.notifyWhenOffline !== false,
    ...(connection.harnessVersion ? { harnessVersion: connection.harnessVersion } : {}),
    ...(connection.capabilities ? { capabilities: connection.capabilities } : {}),
    credentialConfigured: connection.credentialConfigured,
    ...(connection.forgottenAt !== undefined
      ? { forgottenAt: new Date(connection.forgottenAt).toISOString() }
      : {}),
    ...(connection.lastTestAt !== undefined
      ? {
          lastTestAt: new Date(connection.lastTestAt).toISOString(),
          lastTestOk: connection.lastTestOk,
        }
      : {}),
    ...(connection.lastTestError ? { lastTestError: connection.lastTestError } : {}),
    ...(connection.lastSeenAt !== undefined
      ? { lastSeenAt: new Date(connection.lastSeenAt).toISOString() }
      : {}),
    createdAt: new Date(connection.createdAt).toISOString(),
    updatedAt: new Date(connection.updatedAt).toISOString(),
  }
}

export function harnessState(
  manager: HarnessManager,
  control: { desired: boolean; effective: boolean }
): PanelHarnessState {
  const connections = manager.list()
  const unreachable = connections.filter(
    (connection) => connection.online && connection.harnessReachable === false
  ).length
  return {
    configured: manager.configured,
    paired: connections.length,
    online: connections.filter((connection) => connection.online).length,
    ...(unreachable > 0 ? { unreachable } : {}),
    desired: control.desired,
    effective: control.effective,
    ...(manager.lastError ? { error: manager.lastError } : {}),
  }
}

export function harnessList(
  manager: HarnessManager,
  lifecycle?: Pick<AdapterLifecycleService, 'view'>
): PanelHarness[] {
  return manager.listAll().map((connection) => toPanelHarness(connection, lifecycle))
}

export function toPanelHarnessTest(probe: HarnessProbe): PanelHarnessTestResult {
  return {
    ok: probe.ok,
    code: probe.code,
    ...(probe.message ? { message: probe.message } : {}),
    ...(probe.version ? { version: probe.version } : {}),
    ...(probe.status !== undefined ? { status: probe.status } : {}),
    latencyMs: probe.latencyMs,
    checkedAt: new Date().toISOString(),
  }
}
