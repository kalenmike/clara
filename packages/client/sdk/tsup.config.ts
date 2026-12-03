import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/browser.ts', 'src/node.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  splitting: true,
  sourcemap: true,
  platform: 'neutral',
  target: 'es2022',
  noExternal: [/^@clara\//],
  external: ['zod'],
})
