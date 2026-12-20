import { describe, expect, it } from 'vitest'
import {
  claraHubCasesCatalogSchema,
  claraHubCasesUpdateSchema,
  claraHubCloudflareDeployRequestSchema,
  claraHubConfigUpdateSchema,
  claraHubHistoryUpdateSchema,
  claraHubRelayUpdateSchema,
  claraHubSyncUpdateSchema,
  claraThreadMonitorQuerySchema,
  claraThreadMonitorResponseSchema,
} from '../src/index.ts'

const now = '2026-12-20T00:00:00.000Z'

describe('Phase 5 hub control contracts', () => {
  it('validates strict feature, sync, history, and connection bodies', () => {
    expect(claraHubSyncUpdateSchema.parse({ enabled: true, intervalMs: 5_000 })).toEqual({
      enabled: true,
      intervalMs: 5_000,
    })
    expect(claraHubSyncUpdateSchema.safeParse({ enabled: true, intervalMs: 4999 }).success).toBe(
      false
    )
    expect(claraHubSyncUpdateSchema.safeParse({ enabled: true, intervalMs: 900_001 }).success).toBe(
      false
    )
    expect(
      claraHubSyncUpdateSchema.safeParse({ enabled: true, intervalMs: 30_000, x: 1 }).success
    ).toBe(false)
    expect(claraHubHistoryUpdateSchema.parse({ archiveSealDays: 0, retentionDays: 90 })).toEqual({
      archiveSealDays: 0,
      retentionDays: 90,
    })
    expect(claraHubHistoryUpdateSchema.safeParse({}).success).toBe(false)
    expect(claraHubHistoryUpdateSchema.safeParse({ retentionDays: -1 }).success).toBe(false)
  })

  it('allows null config resets and rejects empty or unknown updates', () => {
    expect(
      claraHubConfigUpdateSchema.parse({
        localAccess: 'custom',
        localBindHost: '127.0.0.1',
        pairingBaseUrl: null,
        vapidSubject: null,
      })
    ).toMatchObject({ pairingBaseUrl: null, vapidSubject: null })
    expect(claraHubConfigUpdateSchema.safeParse({}).success).toBe(false)
    expect(
      claraHubConfigUpdateSchema.safeParse({ localAccess: 'loopback', extra: true }).success
    ).toBe(false)
    expect(claraHubConfigUpdateSchema.safeParse({ localAccess: 'public' }).success).toBe(false)
  })

  it('validates relay updates, Case settings, and catalogs', () => {
    expect(
      claraHubRelayUpdateSchema.parse({ url: 'wss://relay.example', agentToken: 'x'.repeat(32) })
    ).toMatchObject({ url: 'wss://relay.example' })
    expect(claraHubRelayUpdateSchema.safeParse({}).success).toBe(false)
    expect(claraHubRelayUpdateSchema.safeParse({ agentToken: '   ' }).success).toBe(false)
    expect(claraHubRelayUpdateSchema.safeParse({ room: 'typed' }).success).toBe(false)

    expect(
      claraHubCasesUpdateSchema.parse({
        enabled: true,
        target: 'fixed',
        adapterId: 'adapter',
        provider: 'provider',
        model: 'model',
        userTurnThreshold: 1000,
        assistantMessageInterval: 1,
        minSummaryIntervalMs: 604_800_000,
      })
    ).toMatchObject({ target: 'fixed' })
    expect(claraHubCasesUpdateSchema.safeParse({}).success).toBe(false)
    expect(claraHubCasesUpdateSchema.safeParse({ userTurnThreshold: 0 }).success).toBe(false)
    expect(
      claraHubCasesCatalogSchema.parse({
        adapterId: 'adapter',
        providers: [
          {
            id: 'provider',
            name: 'Provider',
            models: [{ id: 'model', name: 'Model', providerID: 'provider', enabled: true }],
          },
        ],
      })
    ).toMatchObject({ adapterId: 'adapter' })
  })

  it('validates Cloudflare deployment bodies and thread monitor shapes', () => {
    const accountId = 'a'.repeat(32)
    expect(
      claraHubCloudflareDeployRequestSchema.parse({
        accountId,
        token: 'token',
        rememberToken: true,
        previewUrls: true,
        customDomain: { hostname: 'relay.example.com', zoneId: 'zone-1' },
        disableWorkersDev: true,
      })
    ).toMatchObject({ accountId, previewUrls: true })
    expect(claraHubCloudflareDeployRequestSchema.safeParse({ accountId: 'short' }).success).toBe(
      false
    )
    expect(
      claraHubCloudflareDeployRequestSchema.safeParse({
        accountId,
        customDomain: { hostname: 'relay.example.com', extra: true },
      }).success
    ).toBe(false)

    expect(
      claraThreadMonitorQuerySchema.parse({
        harnessID: 'harness-1',
        running: true,
        archived: false,
        q: 'build',
        limit: 500,
      })
    ).toMatchObject({ limit: 500 })
    expect(claraThreadMonitorQuerySchema.safeParse({ limit: 501 }).success).toBe(false)

    expect(
      claraThreadMonitorResponseSchema.parse({
        generatedAt: now,
        truncated: true,
        harnesses: [
          {
            harnessID: 'harness-1',
            label: 'Harness',
            kind: 'opencode',
            online: true,
            ok: false,
            code: 'offline',
            threadCount: 0,
            runningCount: 0,
          },
        ],
        threads: [
          {
            id: 'thread-1',
            harnessID: 'harness-1',
            harnessLabel: 'Harness',
            harnessKind: 'opencode',
            directory: '/work',
            state: 'idle',
            archived: false,
            snoozed: false,
            automation: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
      })
    ).toMatchObject({ truncated: true, threads: [{ id: 'thread-1' }] })
  })
})
