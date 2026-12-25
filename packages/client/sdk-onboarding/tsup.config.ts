import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/node.ts', 'src/react.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  splitting: true,
  sourcemap: true,
  platform: 'neutral',
  target: 'es2022',
  noExternal: [/^@clara\//],
  external: ['react', /^node:/],
})
