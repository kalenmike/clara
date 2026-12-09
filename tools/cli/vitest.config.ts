import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.mjs'],
    // These tests spawn child processes and wait on their signals.
    hookTimeout: 15_000,
    testTimeout: 15_000,
  },
})
