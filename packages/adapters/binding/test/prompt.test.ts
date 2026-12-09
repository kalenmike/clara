import { expect, it } from 'vitest'
import { renderWorkPrompt, scopeWorkerTools, toolName } from '../src/prompt.ts'

const routerWork = {
  step_path: '1-classifier',
  kind: 'router',
  prompt: [
    '# Primary router',
    '',
    'Choose exactly one route.',
    '',
    '- `content` — a request to write, draft, edit, or deliver prose.',
    '- `software-development` — a normal software feature, bug, or docs request.',
  ].join('\n'),
  context: {
    prompt: 'Add a dark mode toggle to the settings page.',
  },
}

it('renders the root request and the compiled router prompt once', () => {
  const prompt = renderWorkPrompt(routerWork)
  expect(prompt).toMatch(/Add a dark mode toggle/)
  expect(prompt).toMatch(/# Request/)
  expect(prompt).not.toMatch(/# Reference/)
  expect(prompt.match(/`content`/g)?.length).toBe(1)
  expect(prompt).toMatch(/Call `clara_route`/)
  expect(prompt).not.toMatch(/work_token/)
  expect(prompt).not.toMatch(/model:/)
  expect(prompt).not.toMatch(/enforcement:/)
  expect(prompt).not.toMatch(/attempt:/)
  expect(prompt).not.toMatch(/Clara work order/)
})

it('renders declared inputs with labels and full bodies', () => {
  const prompt = renderWorkPrompt({
    step_path: '4-review',
    kind: 'agent',
    prompt: '# Task: Review',
    context: {
      prompt: 'Add a dark mode toggle.',
      inputs: [
        { label: 'spec', path: '1-create_spec', name: 'create_spec', result: 'Spec body.' },
        {
          label: 'tests',
          path: '3-write_tests',
          name: 'write_tests',
          result: { command: 'pnpm test', passed: 12 },
        },
      ],
    },
  })
  expect(prompt).toMatch(/# Inputs/)
  expect(prompt).toMatch(/### spec — create_spec/)
  expect(prompt).toMatch(/Spec body\./)
  expect(prompt).toMatch(/### tests — write_tests/)
  expect(prompt).toMatch(/"passed": 12/)
  expect(prompt).toMatch(/call `clara_complete`/)
})

it('renders a declared input in full', () => {
  const body = 'z'.repeat(20_000)
  const prompt = renderWorkPrompt({
    step_path: '2-next',
    kind: 'agent',
    prompt: '# Task: Next',
    context: {
      prompt: 'do it',
      inputs: [{ label: 'evidence', path: '1-evidence', name: 'collect_evidence', result: body }],
    },
  })
  expect(prompt).toMatch(/z{20000}/)
  expect(prompt).not.toMatch(/truncated/)
})

it('demotes the root request to background scope', () => {
  const prompt = renderWorkPrompt({
    step_path: '2-draft',
    kind: 'agent',
    prompt: '# Task: Draft',
    context: { prompt: 'Write a launch post.' },
  })
  expect(prompt).toMatch(/# Reference: original request/)
  expect(prompt).toMatch(/Background scope only/)
  expect(prompt).toMatch(/Do not restate this request/)
  expect(prompt).toMatch(/Write a launch post\./)
  expect(prompt).not.toMatch(/# Request\n/)
})

it('omits the root request when the step opts out', () => {
  const prompt = renderWorkPrompt({
    step_path: '4-deliver',
    kind: 'agent',
    prompt: '# Task: Deliver',
    request: false,
    context: { prompt: 'Write a launch post.' },
  })
  expect(prompt).not.toMatch(/# Reference/)
  expect(prompt).not.toMatch(/Write a launch post\./)
})

it('renders artifact paths and marks missing files', () => {
  const prompt = renderWorkPrompt({
    step_path: '4-review',
    kind: 'agent',
    prompt: '# Task: Review',
    context: {
      prompt: 'Add a toggle.',
      artifacts: [
        { label: 'spec', path: 'spec.md', exists: true },
        { label: 'docs', path: 'docs/README.md', exists: false },
      ],
    },
  })
  expect(prompt).toMatch(/# Artifacts/)
  expect(prompt).toMatch(/spec — `spec\.md`/)
  expect(prompt).toMatch(/docs — `docs\/README\.md` \(missing\)/)
})

it('renders the previous attempt so a retry does not repeat the work', () => {
  const prompt = renderWorkPrompt({
    step_path: '3-fix',
    kind: 'agent',
    prompt: '# Task: Fix',
    retry: {
      attempt: 1,
      error: 'budget exhausted before the step finished',
      result: { rootCause: 'runtime.ts reserves after the await' },
    },
    context: {
      prompt: 'Fix the repeat notification.',
    },
  })
  expect(prompt).toMatch(/# Previous attempt/)
  expect(prompt).toMatch(/Attempt 1 ended before the step finished/)
  expect(prompt).toMatch(/runtime\.ts reserves after the await/)
  expect(prompt).toMatch(/Do not repeat the same investigation/)
})

it('omits the previous attempt on a first attempt', () => {
  const prompt = renderWorkPrompt({
    step_path: '1-fix',
    kind: 'agent',
    prompt: '# Task: Fix',
    context: { prompt: 'Fix it.' },
  })
  expect(prompt).not.toMatch(/# Previous attempt/)
})

it('renders the failure a recovery step is handling', () => {
  const prompt = renderWorkPrompt({
    step_path: 'verify/on_failure/1-recover',
    kind: 'agent',
    prompt: '# Task: Recover',
    context: {
      prompt: 'Rebuild Clara.',
      failure: {
        step: 'verify',
        attempt: 2,
        error: 'lab is not answering its health endpoint',
        result: { ok: false, services: [{ name: 'lab', healthy: false }] },
      },
    },
  })
  expect(prompt).toMatch(/# Failure being recovered/)
  expect(prompt).toMatch(/verify failed on attempt 2/)
  expect(prompt).toMatch(/lab is not answering its health endpoint/)
  expect(prompt).toMatch(/Work only on recovery/)
})

it('omits the failure section when there is no failure context', () => {
  const prompt = renderWorkPrompt({
    step_path: '1-verify',
    kind: 'agent',
    prompt: '# Task: Verify',
    context: { prompt: 'Verify it.' },
  })
  expect(prompt).not.toMatch(/# Failure being recovered/)
})

it('scopes a router to route and fail and constrains the route enum', () => {
  const tools: Record<string, unknown> = {
    read: {},
    shell: {},
    execute: {},
    search: {},
    [toolName('route')]: { input: { type: 'object' } },
    [toolName('fail')]: {},
    [toolName('complete')]: {},
  }
  scopeWorkerTools(tools, {
    kind: 'router',
    managed: true,
    routes: [{ when: 'content' }, { when: 'software-development' }],
  })
  expect(Object.keys(tools).sort()).toEqual(
    ['execute', 'search', toolName('fail'), toolName('route')].sort()
  )
  const route = tools[toolName('route')] as {
    input: { properties: { route: { enum: string[] } } }
  }
  expect(route.input.properties.route.enum).toEqual(['content', 'software-development'])
})

it('scopes a task to its control tools but keeps repository tools', () => {
  const tools: Record<string, unknown> = {
    read: {},
    shell: {},
    execute: {},
    search: {},
    [toolName('start')]: {},
    [toolName('status')]: {},
    [toolName('complete')]: {},
    [toolName('fail')]: {},
    [toolName('spawn')]: {},
  }
  scopeWorkerTools(tools, { kind: 'agent', managed: true })
  expect(Object.keys(tools).sort()).toEqual(
    [
      'read',
      'shell',
      'execute',
      'search',
      toolName('complete'),
      toolName('fail'),
      toolName('spawn'),
    ].sort()
  )
})

it('never deletes the Code Mode gateway when scoping a router', () => {
  const tools: Record<string, unknown> = {
    execute: {},
    search: {},
    read: {},
    [toolName('route')]: { input: { type: 'object' } },
    [toolName('fail')]: {},
  }
  scopeWorkerTools(tools, { kind: 'router', managed: true })
  expect('execute' in tools).toBeTruthy()
  expect('search' in tools).toBeTruthy()
  expect(toolName('route') in tools).toBeTruthy()
  expect(toolName('fail') in tools).toBeTruthy()
  expect(!('read' in tools)).toBeTruthy()
})

it('does not scope a fallback parent binding', () => {
  const tools: Record<string, unknown> = { read: {}, [toolName('status')]: {} }
  scopeWorkerTools(tools, { kind: 'agent', managed: false })
  expect(Object.keys(tools).sort()).toEqual(['read', toolName('status')].sort())
})
