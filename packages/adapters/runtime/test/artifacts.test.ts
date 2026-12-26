import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLARA_ARTIFACT_MAX_BYTES, type ClaraThreadMessage } from '@clara/api-contract'
import { listArtifacts, readArtifact, registerArtifactRoutes } from '../src/artifacts.ts'
import { MAX_READ_BYTES } from '../src/files.ts'

let root: string
let project: string
const started = Date.now()

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-artifacts-'))
  project = join(root, 'project')
  mkdirSync(project)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function file(path: string, content: string | Buffer = 'text', modified?: number): string {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  if (modified) utimesSync(target, modified / 1_000, modified / 1_000)
  return target
}

function assistant(content: unknown[]): ClaraThreadMessage {
  return {
    id: 'm1',
    type: 'assistant',
    agent: 'test',
    model: { id: 'm', providerID: 'p' },
    time: { created: started },
    content,
  } as ClaraThreadMessage
}

function tool(input: Record<string, unknown>, content: unknown[] = []) {
  return {
    type: 'tool',
    id: 't1',
    name: 'some_unknown_tool',
    time: { created: started },
    state: { status: 'completed', input, content },
  }
}

const say = (text: string) => assistant([{ type: 'text', text }])
const use = (input: Record<string, unknown>) => assistant([tool(input)])

function names(...messages: ClaraThreadMessage[]): string[] {
  return listArtifacts({ messages, directory: project }).data.map((item) => item.name)
}

describe('listArtifacts', () => {
  it('finds a file from any tool field that is a path, whatever the tool is called', () => {
    const plan = file('plans/plan.md')
    const shot = file('shots/home.png')
    const data = file('out/result')
    expect(
      names(use({ file_path: plan }), use({ options: [{ out: shot }] }), use({ p: data }))
    ).toHaveLength(3)
  })

  it('finds documents and media named in a command, a reply, or a file result', () => {
    const shot = file('a/shot.png')
    const report = file('a/report.pdf')
    const chart = file('a/chart.svg')
    expect(
      names(
        use({ command: `node shoot.mjs --out=${shot} && echo done` }),
        say(`I wrote \`${report}\`.`),
        assistant([tool({}, [{ type: 'file', uri: `file://${chart}`, mime: 'image/svg+xml' }])])
      ).sort()
    ).toEqual(['chart.svg', 'report.pdf', 'shot.png'])
  })

  it('leaves out logs and scripts that a command or reply only mentions', () => {
    const log = file('a/check.log')
    const script = file('a/edit.py')
    expect(names(use({ command: `python3 ${script} > ${log}` }), say(`See ${log}`))).toEqual([])
  })

  it('does not take part of a URL or a longer path for a file', () => {
    const shot = file('a/shot.png')
    file('a/shot.png.bak')
    expect(
      names(say(`https://example.com${shot} and $DIR${shot} and ${shot}.bak and ${shot}/more`))
    ).toEqual([])
    expect(names(say(`Saved to ${shot}.`))).toEqual(['shot.png'])
  })

  it('leaves out files unchanged since the thread began', () => {
    const library = file('lib/readme.md', 'old', started - 60_000)
    expect(names(use({ path: library }))).toEqual([])
  })

  it('leaves out the project, its repository, and its linked worktrees', () => {
    const app = join(project, 'packages', 'app')
    mkdirSync(app, { recursive: true })
    const gitdir = join(root, 'worktrees', 'task', '.git')
    file('project/.git/worktrees/task/gitdir', gitdir)
    const inside = file('project/README.md')
    const linked = file('worktrees/task/README.md')
    const outside = file('elsewhere/README.md')
    const found = listArtifacts({
      messages: [use({ a: inside, b: linked, c: outside })],
      directory: app,
    })
    expect(found.data.map((item) => item.path)).toEqual([outside])
  })

  it('includes existing project documents when the assistant explicitly links them', () => {
    const guide = file('project/tools/docs/Codex setup guide.md', '# Setup', started - 30_000)
    const other = file('project/tools/docs/Other.md')
    const messages = [
      say(
        `[Codex setup guide](tools/docs/Codex%20setup%20guide.md#login) and [the same guide](<${guide}:12>)`
      ),
      use({ file_path: other }),
    ]
    const source = { messages, directory: project }
    const { data } = listArtifacts(source)
    expect(data.map(({ path }) => path)).toEqual([guide])
    expect(readArtifact(source, data[0].id)).toMatchObject({ content: '# Setup' })
  })

  it('does not treat remote links or a project symlink to an external old file as shared documents', () => {
    const guide = file('project/docs/setup.md', '# Setup', started - 30_000)
    const outside = file('elsewhere/outside.md', 'outside', started - 30_000)
    const shortcut = join(project, 'shortcut.md')
    symlinkSync(outside, shortcut)
    expect(names(say(`[remote](https://example.test${guide}) [shortcut](${shortcut})`))).toEqual([])
  })

  it('leaves out links into the project, missing files, directories, and harness state', () => {
    const inside = file('project/README.md')
    const link = join(root, 'link.md')
    symlinkSync(inside, link)
    const state = file('state/session.md')
    const found = listArtifacts({
      messages: [use({ a: link, b: join(root, 'gone.md'), c: root, d: state })],
      directory: project,
      ignore: (path) => path.startsWith(join(root, 'state')),
    })
    expect(found.data).toEqual([])
  })

  it('ignores what the person and tool output mention', () => {
    const shot = file('a/shot.png')
    const user = { id: 'u', type: 'user', text: shot, time: { created: started } }
    const output = assistant([tool({}, [{ type: 'text', text: shot }])])
    expect(names(user as ClaraThreadMessage, output)).toEqual([])
  })

  it('lists a file once, newest first, and still works from the home directory', () => {
    const older = file('a/older.md', 'x', started + 1_000)
    const newer = file('a/newer.md', 'x', started + 9_000)
    const messages = [say(`${older} ${newer}`), use({ path: older })]
    const found = listArtifacts({ messages, directory: homedir() })
    expect(found.data.map((item) => item.name)).toEqual(['newer.md', 'older.md'])
    expect(found.data[0]).toMatchObject({ mime: 'text/markdown', path: newer, size: 1 })
    expect(found.data[0]).not.toHaveProperty('real')
  })
})

describe('readArtifact', () => {
  const read = (path: string, raw = false) => {
    const source = { messages: [use({ path })], directory: project }
    return readArtifact(source, listArtifacts(source).data[0]!.id, { raw })
  }

  it('returns text as UTF-8 and other files as base64', () => {
    const image = Buffer.from([0x89, 0x50, 0, 1])
    expect(read(file('a.md', '# Plan'))).toMatchObject({ encoding: 'utf8', content: '# Plan' })
    expect(read(file('a.png', image))).toMatchObject({
      encoding: 'base64',
      content: image.toString('base64'),
      truncated: false,
    })
  })

  it('caps a text preview but returns every byte when raw', () => {
    const path = file('big.md', 'a'.repeat(MAX_READ_BYTES + 10))
    expect(read(path)).toMatchObject({ encoding: 'utf8', truncated: true })
    const raw = read(path, true)
    expect(raw).toMatchObject({ encoding: 'base64', truncated: false })
    expect(Buffer.from(raw.content, 'base64')).toHaveLength(MAX_READ_BYTES + 10)
  })

  it('sends no content for a file over the limit', () => {
    const path = file('huge.zip', Buffer.alloc(CLARA_ARTIFACT_MAX_BYTES + 1))
    expect(read(path)).toMatchObject({ content: '', truncated: true })
  })

  it('refuses an ID that is not in this thread, or stopped being an artifact', () => {
    const path = file('a.md')
    const source = { messages: [use({ path })], directory: project }
    const { id } = listArtifacts(source).data[0]!
    expect(() => readArtifact({ ...source, messages: [say('hi')] }, id)).toThrow('no longer exists')
    rmSync(path)
    symlinkSync(file('secret.txt', 'secret', started - 60_000), path)
    expect(() => readArtifact(source, id)).toThrow('no longer exists')
  })
})

it('serves the list and each file for one thread', async () => {
  const path = file('plan.md', '# Plan')
  const app = new Hono()
  registerArtifactRoutes(app, async (threadID) => ({
    messages: threadID === 't1' ? [use({ path })] : [],
    directory: project,
  }))
  const list = (await (await app.request('/harness/v1/threads/t1/artifacts')).json()) as {
    data: { id: string }[]
  }
  const url = `/harness/v1/threads/t1/artifacts/${list.data[0]!.id}`
  expect(await (await app.request(url)).json()).toMatchObject({ data: { content: '# Plan' } })
  expect(await (await app.request(`${url}?raw=true`)).json()).toMatchObject({
    data: { encoding: 'base64' },
  })
})
