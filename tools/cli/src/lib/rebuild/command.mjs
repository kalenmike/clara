// Help metadata for `pnpm task checkout rebuild`.
//
// The subcommands are rendered as a section instead of router children so the
// task tree forwards `status`, `build`, and the rest to rebuild.mjs unchanged.

export const rebuildCommand = {
  name: 'rebuild',
  summary: 'Snapshot, rebuild, restart, and verify the captured services',
  usage: '<status|build|adapters|restart|health|inspect|recover> [options]',
  sections: [
    {
      label: 'Commands',
      items: [
        {
          name: 'status',
          description: 'Capture the services, deployment modes, and shell state',
        },
        { name: 'build', description: 'Install dependencies and build the checkout' },
        { name: 'adapters', description: 'Reinstall adapters, the agent, and the MCP entry' },
        { name: 'restart', description: 'Restart the captured services from the snapshot' },
        { name: 'health', description: 'Probe the captured services' },
        { name: 'inspect', description: 'Read the snapshot, journal, health, and logs' },
        { name: 'recover', description: 'Restart only expected services that fail health' },
      ],
    },
  ],
  options: [
    { flags: '--root <path>', description: 'build checkout (default: the primary worktree)' },
    {
      flags: '--state <path>',
      description: 'snapshot path (default: <data dir>/rebuild/setup.json)',
    },
    { flags: '--json', description: 'print machine-readable JSON on stdout' },
    { flags: '--dry-run', description: 'show the restart plan without changing services' },
    {
      flags: '--manage-external',
      description: 'restart an engine managed outside this checkout',
    },
    { flags: '--force', description: 'ignore a stale snapshot or completed restart journal' },
    {
      flags: '--skip <service>',
      description: 'skip web, lab, hub, or engine (repeatable)',
    },
    { flags: '--mcp / --no-mcp', description: 'install or skip the MCP entry' },
    { flags: '--lines <n>', description: 'inspect: log tail length' },
  ],
  examples: [
    'pnpm task checkout rebuild',
    'pnpm task checkout rebuild status --json',
    'pnpm task checkout rebuild restart --dry-run',
    'pnpm task checkout rebuild health --json',
    'pnpm task checkout rebuild recover --json',
  ],
}
