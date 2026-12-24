import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // OpenAPI generation and real scrypt hashing are CPU-bound, and slow down
    // well past the 5 s default when several suites share the machine.
    hookTimeout: 15_000,
    testTimeout: 15_000,
  },
})
