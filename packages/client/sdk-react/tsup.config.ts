import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  platform: 'browser',
  target: 'es2022',
  external: ['react', 'react-dom', '@tanstack/react-query', '@clara/sdk'],
})
