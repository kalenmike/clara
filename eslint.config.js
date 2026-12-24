import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores([
    '**/dist/**',
    '**/coverage/**',
    '**/node_modules/**',
    '**/.turbo/**',
    '**/.wrangler/**',
    'packages/ui/src/components/**',
    'apps/**/src-tauri/**',
    'tools/docs/.docusaurus/**',
    'tools/docs/build/**',
  ]),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
    },
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'max-lines': [
        'warn',
        {
          max: 300,
          skipBlankLines: true,
          skipComments: true,
        },
      ],
      'max-lines-per-function': [
        'warn',
        {
          max: 75,
          skipBlankLines: true,
          skipComments: true,
        },
      ],
    },
  },
  {
    files: [
      'apps/web/**/*.{ts,tsx}',
      'apps/hub/panel/**/*.{ts,tsx}',
      'packages/panel/**/*.{ts,tsx}',
      'packages/ui/src/patterns/**/*.{ts,tsx}',
      'packages/client/sdk-react/**/*.{ts,tsx}',
      'packages/client/sdk-onboarding/src/react.ts',
    ],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // Browser dialogs break the app's look and keyboard behavior.
      'no-alert': 'error',
      // React Compiler diagnostics that conflict with imperative event-store and
      // menu patterns used in this app.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/static-components': 'off',
    },
  },
  {
    files: ['tools/docs/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: [
      'packages/client/sdk/src/browser.ts',
      'packages/client/sdk/src/browser-push.ts',
      'packages/client/sdk/src/device-store.browser.ts',
      'packages/client/sdk/src/pairing.browser.ts',
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: [
      'apps/hub/server/**/*.ts',
      'apps/adapters/opencode/plugin/**/*.ts',
      'packages/**/*.ts',
      'infra/**/*.ts',
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['apps/adapters/opencode/plugin/**/*.ts'],
    rules: {
      // The OpenCode plugin context is host-provided and intentionally untyped.
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
    },
  },
  {
    files: ['apps/engine/**/*.ts'],
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['apps/hub/server/**/*.ts'],
    rules: {
      // The hub service is a CLI; startup and pairing output belongs on stdout.
      'no-console': 'off',
    },
  },
  {
    files: [
      'apps/hub/server/src/**/*.ts',
      'apps/engine/src/**/*.ts',
      'packages/lab-server/src/**/*.ts',
      'packages/adapters/runner/src/**/*.ts',
      'packages/adapters/binding/src/**/*.ts',
      'apps/cli/src/supervisor/**/*.ts',
      'apps/cli/src/serve/**/*.ts',
    ],
    ignores: [
      // Command handlers and pairing output are user-facing, not diagnostics.
      'apps/hub/server/src/main.ts',
      'apps/hub/server/src/pairing.ts',
      'apps/engine/src/index.ts',
    ],
    rules: {
      // Runtime diagnostics go through @clara/logging so every line has a
      // timestamp, level, and scope.
      'no-console': 'error',
    },
  },
  {
    files: ['apps/web/vite.config.ts', 'apps/hub/panel/vite.config.ts'],
    languageOptions: { globals: globals.node },
  },
  prettier,
])
