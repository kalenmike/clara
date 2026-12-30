import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraEvent } from '@clara/api-contract'
import { PI_CAPABILITIES } from '../src/capabilities.ts'
import type { PiConfig } from '../src/config.ts'
import { CatalogService } from '../src/catalog.ts'
import { EventBus } from '@clara/adapter-runtime'
import { createAdapterApp } from '../src/handler.ts'
import { probePi } from '../src/discover.ts'
import { SessionIndex } from '../src/pi/indexer.ts'
import { PromptMap } from '../src/prompt-map.ts'
import { PiRuntime } from '../src/runtime.ts'
import { ThreadService } from '../src/threads.ts'

const fake = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url))

afterEach(() => {
  delete process.env.FAKE_PI_UI
})

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'clara-pi-handler-'))
  const project = join(root, 'project')
  mkdirSync(project)
  const config: PiConfig = {
    piPath: fake,
    agentDir: join(root, 'agent'),
    sessionDir: join(root, 'sessions'),
  }
  const events: ClaraEvent[] = []
  const bus = new EventBus()
  bus.subscribe((event) => events.push(event))
  const threads = new ThreadService(
    config,
    new SessionIndex(() => [join(root, 'sessions')]),
    new PromptMap(join(root, 'prompt-ids.json')),
    '0.1.0',
    (event) => bus.publish(event)
  )
  const runtime = new PiRuntime(config, fake, threads, bus)
  const catalog = new CatalogService(config, fake)
  const probe = await probePi(config)
  const app = createAdapterApp({
    threads,
    runtime,
    catalog,
    events: bus,
    probe: async () => probe,
    info: {
      protocol: 3,
      adapter: { name: 'pi', version: '0.1.0' },
      harness: { kind: 'pi', version: probe.version ?? 'unknown' },
      capabilities: PI_CAPABILITIES,
    },
  })
  return { root, project, app, events, threads, runtime }
}

describe('Pi adapter HTTP surface', () => {
  it('reports info and health', async () => {
    const { app, runtime } = await fixture()
    const info = await app.request('/harness/v1/info')
    expect(info.status).toBe(200)
    expect(await info.json()).toMatchObject({
      protocol: 3,
      adapter: { name: 'pi', version: '0.1.0' },
      harness: { kind: 'pi', version: '1.5.2' },
      capabilities: { threads: { move: false } },
    })
    const health = await app.request('/harness/v1/health')
    expect(await health.json()).toMatchObject({ ok: true, code: 'ready' })
    await runtime.close()
  })

  it('creates, lists, prompts, and reads a thread', async () => {
    const { app, project, events, runtime } = await fixture()
    const created = await app.request('/harness/v1/threads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ location: { directory: project }, title: 'API thread' }),
    })
    expect(created.status).toBe(200)
    const thread = (await created.json()) as { id: string; title: string }
    expect(thread.title).toBe('API thread')

    const list = await app.request('/harness/v1/threads')
    expect(((await list.json()) as { data: unknown[] }).data).toHaveLength(1)

    const prompt = await app.request(`/harness/v1/threads/${thread.id}/prompt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'hello' }),
    })
    expect(prompt.status).toBe(200)
    const inbox = (await prompt.json()) as { id: string }
    const started = Date.now()
    while (
      !events.some((event) => event.type === 'thread.idle' && event.data.threadID === thread.id) &&
      Date.now() - started < 5_000
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }

    const messages = await app.request(`/harness/v1/threads/${thread.id}/messages?order=asc`)
    const body = (await messages.json()) as { data: { id: string; type: string }[] }
    expect(body.data[0]).toMatchObject({ id: inbox.id, type: 'user' })
    expect(body.data[1]).toMatchObject({ type: 'assistant' })
    await runtime.close()
  })

  it('lists models, providers, commands, and skills from Pi', async () => {
    const { app, project, runtime } = await fixture()
    const models = (await (
      await app.request(`/harness/v1/models?directory=${project}`)
    ).json()) as {
      data: { id: string; providerID: string }[]
    }
    expect(models.data).toEqual([expect.objectContaining({ id: 'fake-model', providerID: 'fake' })])

    const providers = (await (
      await app.request(`/harness/v1/providers?directory=${project}`)
    ).json()) as { data: { id: string }[] }
    expect(providers.data[0]).toMatchObject({ id: 'fake' })

    const commands = (await (
      await app.request(`/harness/v1/commands?directory=${project}`)
    ).json()) as { data: { name: string }[] }
    expect(commands.data.map((command) => command.name)).toEqual(['review'])

    const skills = (await (
      await app.request(`/harness/v1/skills?directory=${project}`)
    ).json()) as { data: { name: string }[] }
    expect(skills.data.map((skill) => skill.name)).toEqual(['fake'])
    await runtime.close()
  })

  it('returns a VCS summary for a directory', async () => {
    const { app, project, runtime } = await fixture()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: project })
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    writeFileSync(join(project, 'readme.md'), 'first\n')
    git('add', 'readme.md')
    git('commit', '-m', 'initial commit')

    const response = await app.request(
      `/harness/v1/vcs/summary?directory=${encodeURIComponent(project)}`
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      location: { directory: project },
      data: {
        provider: 'git',
        branch: { current: 'main', default: 'main' },
        base: { name: 'main', ref: expect.stringMatching(/^[0-9a-f]{40}$/), source: 'default' },
        dirty: false,
        changedFiles: 0,
        ahead: 0,
        behind: 0,
        worktreeName: null,
        remote: null,
      },
    })
    await runtime.close()
  })

  it('returns commits on the branch since the base commit', async () => {
    const { app, project, runtime } = await fixture()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: project })
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    writeFileSync(join(project, 'readme.md'), 'first\n')
    git('add', 'readme.md')
    git('commit', '-m', 'initial commit')
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: project }).toString().trim()
    writeFileSync(join(project, 'readme.md'), 'second\n')
    git('commit', '-am', 'second commit')

    const response = await app.request(
      `/harness/v1/git/log?directory=${encodeURIComponent(project)}&base=${base}`
    )
    expect(response.status).toBe(200)
    const commits = (await response.json()) as Array<{ subject: string }>
    expect(commits.map((commit) => commit.subject)).toEqual(['second commit'])

    const invalid = await app.request(
      `/harness/v1/git/log?directory=${encodeURIComponent(project)}&base=${encodeURIComponent('main; rm -rf /')}`
    )
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_request' } })
    await runtime.close()
  })

  it('returns an error envelope for a missing thread', async () => {
    const { app, runtime } = await fixture()
    const response = await app.request('/harness/v1/threads/missing')
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({
      error: { code: 'ThreadNotFoundError' },
    })
    await runtime.close()
  })

  it('lists and creates host directories for the folder picker', async () => {
    const { app, runtime } = await fixture()
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'clara-pi-dirs-')))
    mkdirSync(join(directory, 'beta'))
    mkdirSync(join(directory, 'Alpha'))
    writeFileSync(join(directory, 'file.txt'), 'not a directory')

    const info = await app.request('/harness/v1/info')
    expect(await info.json()).toMatchObject({
      capabilities: { directories: { list: true, create: true } },
    })

    const listResponse = await app.request(
      `/harness/v1/directories?path=${encodeURIComponent(directory)}`
    )
    expect(listResponse.status).toBe(200)
    const listing = (await listResponse.json()) as { home: string; data: unknown[] }
    expect(listing).toMatchObject({
      path: directory,
      parent: dirname(directory),
      data: [
        { name: 'Alpha', path: join(directory, 'Alpha') },
        { name: 'beta', path: join(directory, 'beta') },
      ],
    })
    expect(typeof listing.home).toBe('string')

    const createResponse = await app.request('/harness/v1/directories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent: directory, path: 'projects/app' }),
    })
    expect(createResponse.status).toBe(200)
    const created = (await createResponse.json()) as { name: string; path: string }
    expect(created).toEqual({ name: 'app', path: join(directory, 'projects', 'app') })
    expect(statSync(created.path).isDirectory()).toBe(true)

    const conflictResponse = await app.request('/harness/v1/directories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent: directory, path: 'projects/app' }),
    })
    expect(conflictResponse.status).toBe(409)
    expect(await conflictResponse.json()).toMatchObject({ error: { code: 'already_exists' } })

    const invalidResponse = await app.request('/harness/v1/directories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parent: directory, path: '../escape' }),
    })
    expect(invalidResponse.status).toBe(400)
    expect(await invalidResponse.json()).toMatchObject({ error: { code: 'invalid_path' } })

    const missingResponse = await app.request(
      `/harness/v1/directories?path=${encodeURIComponent(join(directory, 'missing'))}`
    )
    expect(missingResponse.status).toBe(404)
    expect(await missingResponse.json()).toMatchObject({ error: { code: 'not_found' } })
    await runtime.close()
  })
})
