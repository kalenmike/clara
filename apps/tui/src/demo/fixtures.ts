import type { ClaraProject, ClaraProjectLocation, ClaraSession, ClaraSpace } from '@clara/sdk'
import type { SpaceSlot, ThreadRow, TranscriptLine } from '../types.ts'

const now = Date.UTC(2026, 11, 5, 10, 0, 0)

const locationOne: ClaraProjectLocation = {
  id: 'location-one',
  projectID: 'project-clara',
  harnessID: 'harness-opencode',
  harnessKind: 'opencode',
  harnessLabel: 'OpenCode',
  online: true,
  directory: '/home/clara/clara',
  canonical: '/home/clara/clara',
  label: 'clara',
  harnessProjectIDs: ['project-clara'],
  linked: true,
  lastSeenAt: now,
  vcs: 'git',
  sandboxes: [],
}

const projectOne: ClaraProject = {
  id: 'project-clara',
  spaceID: 'space-clara',
  canonical: '/home/clara/clara',
  name: 'Clara',
  time: { created: now, updated: now },
  defaultLocationID: locationOne.id,
  locations: [locationOne],
}

const spaceOne: ClaraSpace = {
  id: 'space-clara',
  name: 'Clara',
  icon: { color: 'purple' },
  time: { created: now, updated: now, active: now },
  defaultProjectID: projectOne.id,
  projects: [projectOne],
}

const spaceTwo: ClaraSpace = {
  id: 'space-lab',
  name: 'Lab',
  icon: { color: 'mint' },
  time: { created: now, updated: now, active: now },
  projects: [],
}

export const DEMO_SPACES: ClaraSpace[] = [spaceOne, spaceTwo]

export function demoSession(
  id: string,
  title: string,
  updated: number,
  overrides: Partial<ClaraSession> = {}
): ClaraSession {
  return {
    id,
    harnessID: locationOne.harnessID,
    spaceID: spaceOne.id,
    projectID: projectOne.id,
    harnessProjectID: 'project-clara',
    agent: 'build',
    model: { id: 'openai/gpt-5', providerID: 'openai' },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: updated, updated, idle: updated, viewed: updated },
    title,
    location: { directory: locationOne.directory },
    ...overrides,
  }
}

export const DEMO_THREADS: ClaraSession[] = [
  demoSession('thread-one', 'Build the terminal client', now),
  demoSession('thread-two', 'Fix the pairing flow', now - 60_000, {
    time: { created: now - 120_000, updated: now - 60_000, idle: now - 60_000 },
  }),
  demoSession('thread-three', 'Write the release notes', now - 120_000, {
    agent: 'plan',
    time: { created: now - 180_000, updated: now - 120_000, idle: now - 120_000, unread: now },
  }),
]

export const DEMO_THREAD_ROWS: ThreadRow[] = [
  { session: DEMO_THREADS[0]!, group: 'inbox', kind: 'question', running: false, unread: true },
  { session: DEMO_THREADS[1]!, group: 'outbox', kind: null, running: true, unread: false },
  { session: DEMO_THREADS[2]!, group: 'inbox', kind: 'plan', running: false, unread: true },
]

export const DEMO_SLOTS: SpaceSlot[] = [
  { index: 0, space: spaceOne, kind: 'question', running: 1, active: true },
  { index: 1, space: spaceTwo, kind: null, running: 0, active: false },
  { index: 2, active: false, kind: null, running: 0 },
  { index: 3, active: false, kind: null, running: 0 },
  { index: 4, active: false, kind: null, running: 0 },
]

export const DEMO_TRANSCRIPT: TranscriptLine[] = [
  { text: 'Build the first Clara terminal client', tone: 'user', block: true },
  { text: 'I will start with the header and the Space switcher.', tone: 'assistant' },
  { text: 'thinking  Checking the existing SDK helpers', tone: 'dim' },
  { text: 'bash  rg "chatStore" packages/client/sdk', tone: 'dim' },
  { text: 'The SDK already exposes the stream supervisor and chat store.', tone: 'assistant' },
  { text: 'agent switched to build', tone: 'system' },
  { text: 'Model switched to GPT-5', tone: 'system' },
]
