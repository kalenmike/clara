import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { index: 'src/bin.ts', 'case-bin': 'src/case-bin.ts' },
  format: ['esm'],
  target: 'node22',
  sourcemap: true,
  clean: true,
  noExternal: [/^@clara\//],
  external: ['@modelcontextprotocol/sdk', 'zod'],
})
