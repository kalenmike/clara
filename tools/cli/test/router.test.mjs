import { expect, it } from 'vitest'
import { renderHelp, resolveCommand } from '../src/lib/router.mjs'

const tree = {
  name: 'demo',
  summary: 'Demo tools',
  examples: ['demo run'],
  commands: [
    {
      name: 'run',
      summary: 'Run something',
      usage: '[name]',
      options: [{ flags: '--now', description: 'Run immediately' }],
      run: () => 0,
    },
    {
      name: 'sub',
      summary: 'Subcommands',
      commands: [
        {
          name: 'leaf',
          summary: 'A leaf command',
          run: () => 0,
        },
      ],
    },
  ],
}

it('renders root help with commands, examples, and version', () => {
  const help = renderHelp(tree)
  expect(help).toMatch(/Demo tools/)
  expect(help).toMatch(/demo <command> \[options\]/)
  expect(help).toMatch(/run\s+Run something/)
  expect(help).toMatch(/-v, --version/)
  expect(help).toMatch(/demo run/)
})

it('groups commands under their headings in first-appearance order', () => {
  const grouped = {
    name: 'demo',
    summary: 'Demo tools',
    commands: [
      { name: 'run', summary: 'Run something', group: 'Stack', run: () => 0 },
      { name: 'stop', summary: 'Stop something', group: 'Stack', run: () => 0 },
      { name: 'serve', summary: 'Serve something', group: 'Services', run: () => 0 },
      { name: 'misc', summary: 'Unfiled command', run: () => 0 },
    ],
  }
  const help = renderHelp(grouped)
  expect(help).toMatch(/Stack:\n {2}run\s+Run something\n {2}stop\s+Stop something/)
  expect(help).toMatch(/Services:\n {2}serve\s+Serve something/)
  expect(help).toMatch(/Commands:\n {2}misc\s+Unfiled command/)
  expect(help.match(/Stack:/g)?.length).toBe(1)
  expect(help).not.toMatch(/Services:\n[\s\S]*Stop something/)
})

it('aligns grouped command columns to the widest name', () => {
  const grouped = {
    name: 'demo',
    summary: 'Demo tools',
    commands: [
      { name: 'run', summary: 'Run', group: 'Stack', run: () => 0 },
      { name: 'orchestrator', summary: 'Orchestrate', group: 'Services', run: () => 0 },
    ],
  }
  const help = renderHelp(grouped)
  expect(help).toMatch(/ {2}run {11}Run/)
  expect(help).toMatch(/ {2}orchestrator {2}Orchestrate/)
})

it('renders leaf usage and options', () => {
  const help = renderHelp(tree, ['run'])
  expect(help).toMatch(/demo run \[name\]/)
  expect(help).toMatch(/--now\s+Run immediately/)
  expect(help).not.toMatch(/--version/)
})

it('renders a custom executable name and several usage forms', () => {
  const custom = {
    name: 'demo',
    bin: 'demo-cli',
    summary: 'Demo tools',
    usage: ['one [options]', 'two <archive>'],
    version: false,
    options: [{ flags: '--now', description: 'Run immediately' }],
  }
  const help = renderHelp(custom)
  expect(help).toMatch(/^Usage:\n {2}demo-cli one \[options\]\n {2}demo-cli two <archive>$/m)
  expect(help).not.toMatch(/--version/)
})

it('renders sections with aligned columns', () => {
  const sectioned = {
    name: 'demo',
    summary: 'Demo tools',
    sections: [
      {
        label: 'Targets',
        items: [
          { name: 'run', description: 'Run it' },
          { name: 'orchestrator', description: 'Orchestrate' },
        ],
      },
    ],
    options: [{ flags: '--now', description: 'Run immediately' }],
  }
  const help = renderHelp(sectioned)
  expect(help).toMatch(/Targets:\n {2}run {11}Run it\n {2}orchestrator {2}Orchestrate/)
  expect(help).toMatch(/\nOptions:\n {2}--now {2,}Run immediately\n {2}-h, --help {2,}Show help/)
})

it('renders reminders before examples and can hide the options block', () => {
  const compact = {
    name: 'demo',
    summary: 'Demo tools',
    notes: ['remember this'],
    examples: ['demo run'],
    hideOptions: true,
  }
  const help = renderHelp(compact)
  expect(help).not.toMatch(/^Options:/m)
  expect(help).toMatch(/Remember:\n {2}- remember this[\s\S]*Examples:\n {2}demo run/)
})

it('resolves nested commands and leaves arguments alone', () => {
  const resolved = resolveCommand(tree, ['run', 'thing', '--now'])
  expect(resolved.path.join(' ')).toBe('run')
  expect(resolved.args).toEqual(['thing', '--now'])
  expect(resolved.help).toBe(false)
})

it('resolves nested groups', () => {
  const resolved = resolveCommand(tree, ['sub', 'leaf', '--help'])
  expect(resolved.path.join(' ')).toBe('sub leaf')
  expect(resolved.help).toBe(true)
})

it('resolves help as an explicit request', () => {
  const resolved = resolveCommand(tree, ['help', 'sub'])
  expect(resolved.path.join(' ')).toBe('sub')
  expect(resolved.help).toBe(true)
  expect(resolved.explicitHelp).toBe(true)
})

it('reports an unknown command at its parent', () => {
  const resolved = resolveCommand(tree, ['bogus'])
  expect(resolved.error.token).toBe('bogus')
  expect(resolved.error.path.length).toBe(0)
})

it('stops resolving at a leaf so help can pass through', () => {
  const passthrough = {
    name: 'demo',
    summary: 'Demo',
    commands: [
      {
        name: 'ledger',
        summary: 'Ledger',
        passthroughHelp: true,
        run: () => 0,
      },
    ],
  }
  const resolved = resolveCommand(passthrough, ['ledger', '--help'])
  expect(resolved.path.join(' ')).toBe('ledger')
  expect(resolved.args).toEqual(['--help'])
  expect(resolved.help).toBe(true)
})
