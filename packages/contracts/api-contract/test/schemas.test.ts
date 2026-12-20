import { describe, expect, it } from 'vitest'
import {
  apiErrorSchema,
  apiInfoSchema,
  claraEventSchema,
  claraFormSchema,
  claraHistoryThreadsResponseSchema,
  claraHarnessPairingRequestSchema,
  claraProjectSchema,
  claraRunningToolsResponseSchema,
  claraThreadsResponseSchema,
  claraThreadMessageSchema,
  claraThreadMessagesResponseSchema,
  claraThreadSchema,
  claraVcsGetOutputSchema,
  claraVcsSummaryOutputSchema,
  claraVcsSummarySchema,
  gitCommitSchema,
  gitLogQuerySchema,
} from '../src/index.ts'

const project = {
  id: 'p1',
  spaceID: 's1',
  canonical: '/repo/demo',
  name: 'Demo',
  time: { created: 1, updated: 2 },
  defaultLocationID: 'l1',
  locations: [
    {
      id: 'l1',
      projectID: 'p1',
      harnessID: 'h1',
      harnessKind: 'opencode',
      harnessLabel: 'OpenCode',
      online: true,
      directory: '/repo/demo',
      canonical: '/repo/demo',
      harnessProjectIDs: ['hp1'],
      linked: true,
    },
  ],
}

const thread = {
  id: 's1',
  spaceID: 's1',
  projectID: 'p1',
  harnessProjectID: 'hp1',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  location: { directory: '/repo/demo' },
}

describe('api contract', () => {
  it('validates Clara project and thread DTOs', () => {
    expect(claraProjectSchema.safeParse(project).success).toBe(true)
    expect(claraThreadSchema.safeParse(thread).success).toBe(true)
    expect(
      claraThreadSchema.safeParse({ ...thread, harnessID: 'h1', projectID: 'p1' }).success
    ).toBe(true)
    expect(claraThreadSchema.safeParse({ ...thread, caseID: 'case-1' }).success).toBe(true)
  })

  it('accepts per-harness status on a project thread page', () => {
    expect(
      claraThreadsResponseSchema.safeParse({
        data: [thread],
        cursor: { previous: null, next: null },
        harnesses: [
          {
            harnessID: 'h1',
            label: 'OpenCode',
            kind: 'opencode',
            online: true,
            ok: true,
          },
          {
            harnessID: 'h2',
            label: 'Claude',
            kind: 'claude',
            online: false,
            ok: false,
            code: 'offline',
            message: 'The harness adapter is offline',
          },
        ],
      }).success
    ).toBe(true)
  })

  it('accepts every Clara message shape', () => {
    expect(
      claraThreadMessageSchema.safeParse({
        id: 'm1',
        type: 'assistant',
        time: { created: 1 },
        agent: 'build',
        model: { id: 'model', providerID: 'provider' },
        content: [{ type: 'text', text: 'hello' }],
      }).success
    ).toBe(true)
  })

  it('validates captured history thread listings', () => {
    expect(
      claraHistoryThreadsResponseSchema.safeParse({
        data: [
          {
            threadID: 't1',
            title: 'Planning notes',
            spaceID: 's1',
            projectID: 'p1',
            status: 'ready',
            createdAt: 1,
            updatedAt: 2,
            lastCaptureAt: 2,
            messageCount: 2,
            latestMessage: { preview: 'finished', author: 'build' },
          },
          {
            threadID: 't2',
            status: 'pending',
            createdAt: 1,
            updatedAt: 1,
            messageCount: 0,
          },
        ],
      }).success
    ).toBe(true)
    expect(
      claraHistoryThreadsResponseSchema.safeParse({
        data: [{ threadID: 't1', status: 'adapter', createdAt: 1, updatedAt: 1, messageCount: 0 }],
      }).success
    ).toBe(false)
  })

  it('accepts superseded markers on history message records', () => {
    expect(
      claraThreadMessageSchema.safeParse({
        id: 'm1',
        type: 'user',
        time: { created: 1 },
        text: 'hello',
        superseded: true,
      }).success
    ).toBe(true)
  })

  it('accepts optional history metadata on message pages', () => {
    const page = { data: [], cursor: { previous: null, next: null } }
    expect(claraThreadMessagesResponseSchema.safeParse(page).success).toBe(true)
    expect(
      claraThreadMessagesResponseSchema.safeParse({
        ...page,
        history: { source: 'log', status: 'pending' },
      }).success
    ).toBe(true)
    expect(
      claraThreadMessagesResponseSchema.safeParse({
        ...page,
        history: {
          source: 'log',
          status: 'incomplete',
          gap: 'snapshot_truncated',
          lastError: 'still truncated',
          lastCaptureAt: 10,
        },
      }).success
    ).toBe(true)
    expect(
      claraThreadMessagesResponseSchema.safeParse({
        ...page,
        history: { source: 'adapter', status: 'pending' },
      }).success
    ).toBe(false)
  })

  it('validates Clara events', () => {
    expect(
      claraEventSchema.safeParse({
        id: 'e1',
        created: 1,
        type: 'thread.idle',
        data: { threadID: 's1' },
      }).success
    ).toBe(true)
    expect(
      claraEventSchema.safeParse({
        id: 'e2',
        created: 1,
        type: 'thread.status',
        data: { threadID: 's1', status: { type: 'busy' } },
      }).success
    ).toBe(true)
  })

  it('accepts the delivered inbox item on an inbox event', () => {
    const parsed = claraEventSchema.safeParse({
      id: 'e3',
      created: 1,
      type: 'thread.inbox.delivered',
      data: {
        threadID: 's1',
        inboxID: 'draft-1',
        item: {
          id: 'draft-1',
          threadID: 's1',
          type: 'user',
          delivery: 'steer',
          payload: { text: 'Hello' },
          time: { created: 1 },
        },
      },
    })
    expect(parsed.success).toBe(true)
    expect(
      claraEventSchema.safeParse({
        id: 'e4',
        created: 1,
        type: 'thread.inbox.delivered',
        data: { threadID: 's1', inboxID: 'draft-1' },
      }).success
    ).toBe(true)
  })

  it('validates forms and VCS wrappers', () => {
    expect(
      claraFormSchema.safeParse({
        id: 'f1',
        threadID: 's1',
        title: 'Question',
        fields: [
          {
            key: 'answer',
            type: 'string',
          },
        ],
      }).success
    ).toBe(true)
    expect(
      claraVcsGetOutputSchema.safeParse({
        location: { directory: '/workspace/demo' },
        data: { branch: { current: 'main', default: 'main' } },
      }).success
    ).toBe(true)
  })

  it('validates VCS summaries', () => {
    const summary = {
      provider: 'git',
      branch: { current: 'feature', default: 'main', detached: '9f4c2a1' },
      base: { name: 'main', ref: 'a'.repeat(40), source: 'default' },
      dirty: true,
      changedFiles: 2,
      ahead: 2,
      behind: 1,
      worktreeName: 'feature-wt',
      remote: {
        name: 'origin',
        fetch: 'git@github.com:kalenmike/clara.git',
        push: 'git@github.com:kalenmike/clara-fork.git',
      },
    }
    expect(claraVcsSummarySchema.safeParse(summary).success).toBe(true)
    expect(
      claraVcsSummarySchema.safeParse({
        ...summary,
        base: null,
        dirty: null,
        changedFiles: null,
        ahead: null,
        behind: null,
        worktreeName: null,
        remote: null,
        extra: 'kept',
      }).success
    ).toBe(true)
    expect(claraVcsSummarySchema.safeParse({ ...summary, ahead: -1 }).success).toBe(false)
    expect(claraVcsSummarySchema.safeParse({ ...summary, behind: -1 }).success).toBe(false)
    expect(claraVcsSummarySchema.safeParse({ ...summary, behind: undefined }).success).toBe(false)
    expect(claraVcsSummarySchema.safeParse({ ...summary, changedFiles: -1 }).success).toBe(false)
    expect(claraVcsSummarySchema.safeParse({ ...summary, dirty: 'yes' }).success).toBe(false)
    expect(
      claraVcsSummarySchema.safeParse({
        ...summary,
        remote: { name: 'origin', fetch: 'git@github.com:kalenmike/clara.git' },
      }).success
    ).toBe(false)
    expect(
      claraVcsSummaryOutputSchema.safeParse({
        location: { directory: '/workspace/demo' },
        data: null,
      }).success
    ).toBe(true)
    expect(
      claraVcsSummaryOutputSchema.safeParse({
        location: { directory: '/workspace/demo' },
        data: summary,
      }).success
    ).toBe(true)
  })

  it('validates optional harness paths without stripping spaces', () => {
    const parsed = claraHarnessPairingRequestSchema.safeParse({
      kind: 'pi',
      harnessPath: '/opt/My Tools/pi',
    })
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.harnessPath).toBe('/opt/My Tools/pi')
    expect(
      claraHarnessPairingRequestSchema.safeParse({ kind: 'pi', harnessPath: '   ' }).success
    ).toBe(false)
    expect(
      claraHarnessPairingRequestSchema.safeParse({
        kind: 'pi',
        harnessPath: '/tmp/pi\nrm -rf /',
      }).success
    ).toBe(false)
    expect(
      claraHarnessPairingRequestSchema.safeParse({
        kind: 'pi',
        harnessPath: `/${'a'.repeat(2_048)}`,
      }).success
    ).toBe(false)
  })

  it('validates running responses with host identity, resources, and the hub machine', () => {
    const harness = {
      harnessID: 'h1',
      kind: 'opencode',
      label: 'OpenCode',
      online: true,
      ok: true,
      createdAt: 1,
    }
    const response = {
      data: [
        {
          id: 'cmd-1',
          harnessID: 'h1',
          thread,
          name: 'bash',
          kind: 'command',
          status: 'running',
          command: 'pnpm test',
          startedAt: 1,
          updatedAt: 2,
        },
      ],
      harnesses: [
        {
          ...harness,
          host: 'dev-box',
          hostInfo: { hostname: 'dev-box', platform: 'linux', installMethod: 'local' },
          resources: {
            sampledAt: '2026-01-01T00:00:00.000Z',
            platform: 'linux',
            arch: 'x64',
            cpu: {
              cores: 2,
              hostCores: 4,
              usagePercent: 25,
              source: 'cgroup',
              load1: 0.5,
            },
            memory: {
              totalBytes: 1_000,
              freeBytes: 250,
              usedPercent: 75,
              source: 'cgroup',
              hostTotalBytes: 2_000,
              processRssBytes: 100,
            },
            disks: [
              {
                label: 'Adapter data',
                path: '/data',
                totalBytes: 100,
                freeBytes: 25,
                usedPercent: 75,
              },
            ],
          },
        },
      ],
      hubMachine: { hostname: 'hub-box' },
    }
    expect(claraRunningToolsResponseSchema.safeParse(response).success).toBe(true)
    expect(
      claraRunningToolsResponseSchema.safeParse({
        data: [],
        harnesses: [harness],
      }).success
    ).toBe(true)
    expect(
      claraRunningToolsResponseSchema.safeParse({
        data: [],
        harnesses: [{ ...harness, resources: { cpu: {} } }],
      }).success
    ).toBe(false)
  })

  it('validates hub info', () => {
    const parsed = apiInfoSchema.safeParse({
      server: { version: '0.1.0', protocol: 1, startedAt: 1, pid: 2 },
      harness: {
        configured: true,
        generation: 1,
        paired: 1,
        online: 1,
        lastError: null,
      },
      agent: { version: '0.1.0', protocol: 1, casesEnabled: true },
      api: { version: 'v1', openapi: '/openapi.json', docs: '/docs' },
    })
    expect(parsed.success).toBe(true)
  })

  it('validates Git log base refs and errors', () => {
    expect(gitLogQuerySchema.safeParse({ directory: '/repo', base: 'abc1234' }).success).toBe(true)
    expect(gitLogQuerySchema.safeParse({ directory: '/repo', base: 'a'.repeat(64) }).success).toBe(
      true
    )
    expect(
      gitLogQuerySchema.safeParse({ directory: '/repo', harnessID: 'h1', base: 'abcd' }).success
    ).toBe(true)
    expect(gitLogQuerySchema.safeParse({ directory: '/repo', base: 'abc' }).success).toBe(false)
    expect(
      gitLogQuerySchema.safeParse({ directory: '/repo', base: 'main; rm -rf /' }).success
    ).toBe(false)
    expect(gitLogQuerySchema.safeParse({ directory: '/repo', base: 'HEAD^' }).success).toBe(false)
    expect(gitLogQuerySchema.safeParse({ directory: '/repo', since: 1 }).success).toBe(false)
    expect(
      gitCommitSchema.safeParse({
        hash: 'abc1234',
        authorName: 'A',
        authorEmail: 'a@example.com',
        authoredAt: '2026-01-01T00:00:00.000Z',
        subject: 'feat: test',
        body: '',
      }).success
    ).toBe(true)
    expect(
      apiErrorSchema.safeParse({ error: { code: 'not_found', message: 'missing' } }).success
    ).toBe(true)
  })
})
