import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import { builtinRules } from 'eslint/use-at-your-own-risk'
import claraUiPlugin from './tools/cli/src/lib/eslint-plugin-clara-ui.mjs'
import oversizedFiles from './tools/cli/src/lib/oversized-files.json' with { type: 'json' }
import { UI_SURFACE_GLOBS, UI_SURFACE_TEST_IGNORES } from './tools/cli/src/lib/ui-surfaces.mjs'

const MAX_FILE_LINES = 1000
const COUNTED_LINES = { skipBlankLines: true, skipComments: true }

// Files that were over the ceiling when it was introduced. Each is held near
// the size it had then, so it can shrink but not grow. The headroom absorbs
// small edits from branches that merge without seeing each other. Remove an
// entry once its file is under the ceiling; never add one.
const OVERSIZED_HEADROOM_LINES = 25
const oversizedFileCeilings = Object.entries(oversizedFiles).map(([file, max]) => ({
  files: [file],
  rules: {
    'clara-size/max-lines': ['error', { ...COUNTED_LINES, max: max + OVERSIZED_HEADROOM_LINES }],
  },
}))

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
    plugins: { 'clara-size': { rules: { 'max-lines': builtinRules.get('max-lines') } } },
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // A hard ceiling on file size. The 300-line warning below stays the target.
      'clara-size/max-lines': ['error', { ...COUNTED_LINES, max: MAX_FILE_LINES }],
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
      'packages/lab/**/*.{ts,tsx}',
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
  ...oversizedFileCeilings,
  {
    files: ['**/*.generated.ts'],
    rules: { 'clara-size/max-lines': 'off', 'max-lines': 'off' },
  },
  {
    files: UI_SURFACE_GLOBS,
    rules: {
      // Controls come from the shared UI kit; surfaces never import a
      // primitive library directly or reach into the kit's source tree.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'sonner',
              message: 'Import toast from @clara/ui/components/sonner.',
            },
            {
              name: 'cmdk',
              message: 'Use Command from @clara/ui/components/command.',
            },
            {
              name: 'radix-ui',
              message: 'Use the shared primitives from @clara/ui/components/*.',
            },
            {
              name: 'class-variance-authority',
              message: 'Keep component variants inside the shared UI kit.',
            },
          ],
          patterns: [
            {
              group: [
                '@radix-ui/*',
                '@base-ui/*',
                '@base-ui-components/*',
                '@headlessui/*',
                '@ariakit/*',
                '@chakra-ui/*',
                '@mantine/*',
                '@mui/*',
                '@react-spectrum/*',
                '@emotion/*',
                'antd',
                'react-aria-components',
                'styled-components',
                'tailwind-variants',
                'tailwind-merge',
                'clsx',
              ],
              message: 'Use the shared primitives from @clara/ui/components/*.',
            },
            {
              group: ['@clara/ui/src/*', '**/packages/ui/src/**'],
              message:
                'Import from @clara/ui/components/*, @clara/ui/patterns/*, or @clara/ui/lib/*.',
            },
          ],
        },
      ],
    },
  },
  {
    files: UI_SURFACE_GLOBS,
    ignores: UI_SURFACE_TEST_IGNORES,
    plugins: { 'clara-ui': claraUiPlugin },
    rules: {
      'clara-ui/no-surface-elements': 'error',
      'clara-ui/no-surface-interactive-role': 'error',
      'clara-ui/no-surface-dynamic-elements': 'error',
      'clara-ui/no-surface-inline-typography': 'error',
      // Typography comes from the shared kit; surface code may not set font
      // sizes directly through Tailwind.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'Literal[value=/(?:^|\\s)(?:[^\\s]*:)?text-(?:(?:micro|caption|body|reading|heading|title|display|xs|sm|base|lg|xl|[2-9]xl)|\\[(?:length:)?[0-9.]+(?:px|rem|em|pt|ch|ex|vw|vh|vmin|vmax|%)\\])/]',
          message:
            'Do not set font sizes with Tailwind classes in surface code. Use a shared typography variant or control size prop instead.',
        },
        {
          selector:
            'TemplateElement[value.raw=/(?:^|\\s)(?:[^\\s]*:)?text-(?:(?:micro|caption|body|reading|heading|title|display|xs|sm|base|lg|xl|[2-9]xl)|\\[(?:length:)?[0-9.]+(?:px|rem|em|pt|ch|ex|vw|vh|vmin|vmax|%)\\])/]',
          message:
            'Do not set font sizes with Tailwind classes in surface code. Use a shared typography variant or control size prop instead.',
        },
      ],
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
