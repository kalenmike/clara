// Tag and dispatch the release channels. Adapters use their existing workflow
// dispatch script; the command and desktop channels push a release tag.

import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { root, fail, runNode } from '../lib/router.mjs'
import { git, gitOutput } from '../lib/worktree.mjs'

const notes = [
  'Releases publish artifacts only; the registry is not rebuilt automatically.',
  'Build and deploy it locally with `pnpm build:registry`, `pnpm check:registry`, and `pnpm task deploy registry`.',
  '`adapters` dispatches a workflow; `cli`, `desktop`, and `tui` push a release tag.',
]

function releaseAdapters(args) {
  return runNode(join(root, 'tools/adapters/release.mjs'), args)
}

function parseTaggedArgs(args, command) {
  try {
    return parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        version: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        wait: { type: 'boolean', default: false },
      },
    }).values
  } catch (error) {
    fail(`${command}: ${error instanceof Error ? error.message : String(error)}`, 2)
  }
}

function normalizeVersion(value) {
  const version = String(value).replace(/^v/, '').trim()
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    fail(`Invalid version "${value}": use semver without a leading v.`, 2)
  }
  return version
}

function taggedRelease({ channel, workflow, prefix, message }) {
  return (args) => {
    const values = parseTaggedArgs(args, channel)
    if (!values.version) fail('--version <v> is required.', 2)

    const version = normalizeVersion(values.version)
    const tag = `${prefix}${version}`
    const dryRun = values['dry-run']

    console.log(`Channel:  ${channel}`)
    console.log(`Version:  ${version}`)
    console.log(`Tag:      ${tag}`)
    console.log(`Workflow: ${workflow}`)

    const status = gitOutput(['status', '--porcelain'], root).trim()
    if (status) {
      if (dryRun) console.log('Working tree: dirty (a real release would refuse).')
      else fail(`The working tree is dirty. Commit or stash changes before releasing.\n\n${status}`)
    } else {
      console.log('Working tree: clean')
    }

    const exists = git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], root, {
      allowFailure: true,
    }).ok
    if (exists) {
      if (dryRun) console.log(`Tag ${tag} already exists locally (a real release would refuse).`)
      else fail(`Tag ${tag} already exists. Delete it or choose another version.`)
    }

    if (dryRun) {
      console.log('')
      console.log('Would run:')
      console.log(`  git tag -a ${tag} -m "${message} ${version}"`)
      console.log(`  git push origin ${tag}`)
      if (values.wait) {
        console.log(`  gh run list --workflow ${workflow} --limit 1`)
        console.log('  gh run watch <run-id> --exit-status')
      }
      return 0
    }

    const tagged = git(['tag', '-a', tag, '-m', `${message} ${version}`], root, {
      allowFailure: true,
    })
    if (!tagged.ok) {
      process.stderr.write(tagged.stderr)
      fail(`Could not create ${tag}.`)
    }

    const pushed = git(['push', 'origin', tag], root, { allowFailure: true })
    if (!pushed.ok) {
      process.stderr.write(pushed.stderr)
      fail(`Could not push ${tag}. The local tag remains; push it or delete it before retrying.`)
    }

    console.log('')
    console.log(`Pushed ${tag}.`)
    console.log(`Follow the release with: gh run list --workflow ${workflow} --limit 1`)

    if (values.wait) return waitForWorkflow(workflow)
    return 0
  }
}

function waitForWorkflow(workflow) {
  const runs = JSON.parse(
    gh(['run', 'list', '--workflow', workflow, '--limit', '1', '--json', 'databaseId,status,url'])
      .stdout
  )
  const run = runs[0]
  if (!run) fail(`No ${workflow} run found after pushing the tag.`)

  if (run.status !== 'completed') {
    gh(['run', 'watch', String(run.databaseId), '--exit-status'], { inherit: true })
  }

  const finished = JSON.parse(
    gh(['run', 'view', String(run.databaseId), '--json', 'status,conclusion,url']).stdout
  )
  if (finished.status !== 'completed' || finished.conclusion !== 'success') {
    fail(
      `Workflow ${run.databaseId} finished with ${finished.conclusion ?? finished.status}. ` +
        `See ${finished.url ?? run.url}`
    )
  }

  console.log(`Workflow: ${finished.url ?? run.url}`)
  return 0
}

function gh(args, { inherit = false } = {}) {
  const result = spawnSync('gh', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  })
  if (result.error) {
    fail(`gh is required for --wait: ${result.error.message}. Install gh or omit --wait.`)
  }
  if (result.status !== 0) {
    fail(`gh ${args.join(' ')} failed.\n${(result.stderr ?? '').trim()}`)
  }
  return result
}

const releaseCommand = {
  name: 'release',
  group: 'Release',
  summary: 'Publish adapter, desktop, terminal, or packaged-command releases.',
  notes,
  examples: [
    'pnpm task release adapters',
    'pnpm task release cli --version 0.2.0',
    'pnpm task release desktop --version 0.2.0 --dry-run',
    'pnpm task release tui --version 0.2.0 --wait',
  ],
  commands: [
    {
      name: 'adapters',
      summary: 'Dispatch the adapter release workflow for all platforms',
      usage:
        '[--ref <ref>] [--version <version>] [--kinds <list>] [--repo <owner/repo>] [--dry-run] [--no-wait] [--force] [--registry]',
      options: [
        { flags: '--ref <ref>', description: 'Git ref to release (default main)' },
        { flags: '--version <version>', description: 'Override the workflow version' },
        { flags: '--kinds <list>', description: 'all or opencode,claude,pi' },
        { flags: '--repo <owner/repo>', description: 'GitHub repository' },
        { flags: '--dry-run', description: 'Build the archives without publishing a release' },
        { flags: '--no-wait', description: 'Dispatch without waiting for the workflow' },
        { flags: '--force', description: 'Rebuild an existing release tag' },
        { flags: '--registry', description: 'Dispatch the registry workflow explicitly' },
      ],
      examples: [
        'pnpm task release adapters',
        'pnpm task release adapters --kinds opencode',
        'pnpm task release adapters --dry-run',
      ],
      run: releaseAdapters,
    },
    {
      name: 'desktop',
      summary: 'Tag and push a desktop release; CI builds every platform',
      usage: '--version <v> [--dry-run] [--wait]',
      options: [
        {
          flags: '--version <v>',
          description: 'Release version without a leading v (required)',
        },
        { flags: '--dry-run', description: 'Print the tag and push commands' },
        { flags: '--wait', description: 'Watch the release workflow after pushing' },
      ],
      examples: [
        'pnpm task release desktop --version 0.2.0',
        'pnpm task release desktop --version 0.2.0 --dry-run',
        'pnpm task release desktop --version 0.2.0 --wait',
      ],
      notes: [
        'Pushes `desktop-v<version>`, which triggers `.github/workflows/desktop-releases.yml`.',
        'This task does not build installers locally; use `pnpm task desktop package` for this platform.',
      ],
      run: taggedRelease({
        channel: 'desktop',
        workflow: 'desktop-releases.yml',
        prefix: 'desktop-v',
        message: 'Clara Desktop',
      }),
    },
    {
      name: 'tui',
      summary: 'Tag and push a terminal-client release; CI builds every platform',
      usage: '--version <v> [--dry-run] [--wait]',
      options: [
        {
          flags: '--version <v>',
          description: 'Release version without a leading v (required)',
        },
        { flags: '--dry-run', description: 'Print the tag and push commands' },
        { flags: '--wait', description: 'Watch the release workflow after pushing' },
      ],
      examples: [
        'pnpm task release tui --version 0.2.0',
        'pnpm task release tui --version 0.2.0 --dry-run',
        'pnpm task release tui --version 0.2.0 --wait',
      ],
      notes: [
        'Pushes `tui-v<version>`, which triggers `.github/workflows/tui-releases.yml`.',
        'Publish the terminal release before rebuilding a full registry, which requires the `tui` interface.',
      ],
      run: taggedRelease({
        channel: 'tui',
        workflow: 'tui-releases.yml',
        prefix: 'tui-v',
        message: 'Clara Terminal',
      }),
    },
    {
      name: 'cli',
      summary: 'Tag and push a packaged-command release; CI builds every platform',
      usage: '--version <v> [--dry-run] [--wait]',
      options: [
        {
          flags: '--version <v>',
          description: 'Release version without a leading v (required)',
        },
        { flags: '--dry-run', description: 'Print the tag and push commands' },
        { flags: '--wait', description: 'Watch the release workflow after pushing' },
      ],
      examples: [
        'pnpm task release cli --version 0.2.0',
        'pnpm task release cli --version 0.2.0 --dry-run',
        'pnpm task release cli --version 0.2.0 --wait',
      ],
      notes: ['Pushes `v<version>`, which triggers `.github/workflows/package-releases.yml`.'],
      run: taggedRelease({
        channel: 'cli',
        workflow: 'package-releases.yml',
        prefix: 'v',
        message: 'Clara',
      }),
    },
  ],
}

export { releaseCommand }
