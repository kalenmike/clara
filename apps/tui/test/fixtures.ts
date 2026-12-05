import type { ClaraProject, ClaraProjectLocation, ClaraSpace } from '@clara/sdk'
import type { SpaceSlot } from '../src/types.ts'

const now = Date.UTC(2026, 11, 5, 10, 0, 0)

const location: ClaraProjectLocation = {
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

const project: ClaraProject = {
  id: 'project-clara',
  spaceID: 'space-clara',
  canonical: '/home/clara/clara',
  name: 'Clara',
  time: { created: now, updated: now },
  defaultLocationID: location.id,
  locations: [location],
}

const space: ClaraSpace = {
  id: 'space-clara',
  name: 'Clara',
  icon: { color: 'purple' },
  time: { created: now, updated: now, active: now },
  defaultProjectID: project.id,
  projects: [project],
}

const secondSpace: ClaraSpace = {
  id: 'space-lab',
  name: 'Lab',
  icon: { color: 'mint' },
  time: { created: now, updated: now, active: now },
  projects: [],
}

/** Minimal Spaces and slots for presentational component tests. */
export const TEST_SPACES: ClaraSpace[] = [space, secondSpace]

export const TEST_SLOTS: SpaceSlot[] = [
  { index: 0, space, kind: 'question', running: 1, active: true },
  { index: 1, space: secondSpace, kind: null, running: 0, active: false },
  { index: 2, active: false, kind: null, running: 0 },
  { index: 3, active: false, kind: null, running: 0 },
  { index: 4, active: false, kind: null, running: 0 },
]
