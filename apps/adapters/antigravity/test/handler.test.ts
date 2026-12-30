import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  antigravityVersionWarning,
  deleteConversation,
  parseInstallOptions,
} from '../src/discover.ts'
import { isHarnessState } from '../src/threads.ts'
import { fake, fixture } from './fixture.ts'

const closers: (() => Promise<void>)[] = []

afterEach(async () => {
  delete process.env.FAKE_AGY_SIGNED_OUT
  await Promise.all(closers.splice(0).map((close) => close()))
})

function setup() {
  const base = fixture()
  const adapter = base.start()
  closers.push(adapter.close)
  const request = async (path: string, method = 'GET', body?: unknown) => {
    const response = await adapter.app.request(`/harness/v1${path}`, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
      headers: { 'content-type': 'application/json' },
    })
    const text = await response.text()
    return { status: response.status, body: text ? (JSON.parse(text) as unknown) : undefined }
  }
  return { ...base, ...adapter, request }
}

describe('Antigravity version warning', () => {
  it('names a version outside the tested line and stays quiet otherwise', () => {
    expect(antigravityVersionWarning('1.6.4')).toBeUndefined()
    expect(antigravityVersionWarning(undefined)).toBeUndefined()
    expect(antigravityVersionWarning('1.7.0')).toContain('outside the tested 1.6.x line')
  })
})

describe('Antigravity adapter HTTP surface', () => {
  it('reports health and plan limits without letting agy update itself', async () => {
    const { request, lines } = setup()
    expect((await request('/health')).body).toMatchObject({ ok: true, version: '1.6.4' })
    expect((await request('/usage')).body).toEqual({
      data: {
        providerID: 'antigravity',
        plan: 'Antigravity',
        windows: [
          {
            id: 'gemini-weekly',
            label: 'Weekly limit',
            usedPercent: 25,
            resetsAt: Date.parse('2027-01-01T01:38:38Z'),
          },
        ],
      },
    })
    expect(lines('updated')).toEqual([])
  })

  it('creates, renames, lists, and deletes a thread nobody has prompted', async () => {
    const { request, project, lines } = setup()
    const created = await request('/threads', 'POST', { location: { directory: project } })
    const { id } = created.body as { id: string }
    expect((await request(`/threads/${id}`, 'PATCH', { title: 'Renamed' })).status).toBe(204)
    expect((await request(`/threads?directory=${project}`)).body).toMatchObject({
      data: [{ id, title: 'Renamed', mode: { kind: 'act', optionID: 'auto' } }],
    })
    expect((await request('/projects')).body).toMatchObject([{ id: project }])
    expect((await request(`/threads/${id}`, 'DELETE')).status).toBe(204)
    expect(lines('cleaned')).toEqual([`conversations clean --yes ${id}`])
    expect((await request(`/threads/${id}`)).status).toBe(404)
  })

  it('lists models with levels, separates skills, and reuses one hidden session', async () => {
    const { request, project, root } = setup()
    const skill = join(project, '.agents', 'skills', 'review_code')
    mkdirSync(skill, { recursive: true })
    writeFileSync(join(skill, 'SKILL.md'), '---\nname: review_code\n---\nLook closely.')
    const query = `?directory=${project}`
    expect((await request(`/models${query}`)).body).toMatchObject({
      data: [
        { id: 'gemini-helium', variants: [{ id: 'low' }, { id: 'high' }] },
        { id: 'gemini-4-hydrogen', variants: [{ id: 'low' }, { id: 'high' }] },
      ],
    })
    expect((await request(`/commands${query}`)).body).toMatchObject({ data: [{ name: 'compact' }] })
    expect((await request(`/skills${query}`)).body).toMatchObject({
      data: [{ id: 'review-code', path: join(skill, 'SKILL.md') }],
    })
    expect((await request('/threads')).body).toMatchObject({ data: [] })
    const sessions = readFileSync(join(root, 'sessions.json'), 'utf8')
    expect(Object.keys(JSON.parse(sessions) as object)).toHaveLength(1)
  })

  it('lists the catalog without a directory using the isolated control directory', async () => {
    const { request, root } = setup()
    const models = await request('/models')
    expect(models.status).toBe(200)
    expect(models.body).toMatchObject({
      location: { directory: '' },
      data: [
        { id: 'gemini-helium', variants: [{ id: 'low' }, { id: 'high' }] },
        { id: 'gemini-4-hydrogen', variants: [{ id: 'low' }, { id: 'high' }] },
      ],
    })
    const providers = await request('/providers')
    expect(providers.status).toBe(200)
    expect(providers.body).toMatchObject({
      location: { directory: '' },
      data: [{ id: 'antigravity', name: 'Antigravity', activation: 'enabled' }],
    })
    const commands = await request('/commands')
    expect(commands.status).toBe(200)
    expect(commands.body).toMatchObject({
      location: { directory: '' },
      data: expect.arrayContaining([{ name: 'compact', description: expect.any(String) }]),
    })
    const skills = await request('/skills')
    expect(skills.status).toBe(200)
    expect(skills.body).toMatchObject({ location: { directory: '' }, data: expect.any(Array) })

    expect((await request('/threads')).body).toMatchObject({ data: [] })
    const sessions = JSON.parse(readFileSync(join(root, 'sessions.json'), 'utf8')) as Record<
      string,
      { cwd: string; workspaces: string[] }
    >
    const entries = Object.values(sessions)
    expect(entries).toHaveLength(1)
    expect(entries[0]?.cwd).toBe(join(root, 'control'))
    expect(entries[0]?.workspaces).toEqual([join(root, 'control'), join(root, 'control')])
  })

  it('changes the mode and offers the rest as options', async () => {
    const { request, project } = setup()
    const created = await request('/threads', 'POST', { location: { directory: project } })
    const { id } = created.body as { id: string }
    const mode = await request(`/threads/${id}/mode`, 'POST', { optionID: 'accept-edits' })
    expect(mode.body).toMatchObject({ kind: 'custom', label: 'Accept Edits', planAvailable: true })
    expect((await request(`/threads/${id}/modes`)).body).toMatchObject({
      current: { optionID: 'accept-edits' },
      options: [{ id: 'plan' }, { id: 'auto', kind: 'act' }, { id: 'default' }, {}],
    })
  })

  it('explains a signed-out machine', async () => {
    process.env.FAKE_AGY_SIGNED_OUT = '1'
    const { request, project } = setup()
    expect(await request('/threads', 'POST', { location: { directory: project } })).toMatchObject({
      status: 502,
      body: {
        error: { code: 'harness_auth', message: expect.stringContaining('agy login') as string },
      },
    })
  })

  it('never runs a delete without a full conversation id', async () => {
    const { lines } = setup()
    for (const id of ['', '--older-than', 'abc']) {
      await expect(deleteConversation(fake, id)).rejects.toThrow('not an Antigravity conversation')
    }
    expect(lines('cleaned')).toEqual([])
  })

  it('offers documents Antigravity wrote and hides its own state', () => {
    const brain = join(homedir(), '.gemini', 'antigravity-cli', 'brain', 'id')
    expect(isHarnessState(join(brain, 'plan.md'))).toBe(false)
    expect(isHarnessState('/tmp/report.md')).toBe(false)
    expect(isHarnessState(join(brain, 'plan.md.metadata.json'))).toBe(true)
    expect(isHarnessState(join(brain, '.system_generated', 'tasks', 'task-1.log'))).toBe(true)
    expect(isHarnessState(join(homedir(), '.gemini', 'antigravity-cli', 'settings.json'))).toBe(
      true
    )
  })

  it('lists artifacts for a thread', async () => {
    const { request, project } = setup()
    const created = await request('/threads', 'POST', { location: { directory: project } })
    const { id } = created.body as { id: string }
    expect((await request(`/threads/${id}/artifacts`)).body).toEqual({ data: [], truncated: false })
  })

  it('rejects invalid install numbers', () => {
    expect(parseInstallOptions(['--agy-path', '/x/agy', '--max-processes', '2'])).toMatchObject({
      agyPath: '/x/agy',
      maxProcesses: 2,
    })
    expect(() => parseInstallOptions(['--idle-timeout', 'soon'])).toThrow('--idle-timeout')
  })
})
