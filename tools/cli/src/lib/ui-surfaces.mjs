/**
 * Shared ownership policy for the browser surfaces that consume @clara/ui.
 *
 * ESLint, the manifest checks, and the radius guard import this module so a
 * new surface, primitive, or UI dependency is covered by every gate at once.
 */

export const UI_SURFACE_ROOTS = [
  'apps/web',
  'apps/hub/panel',
  'packages/panel',
  'packages/lab',
  'tools/lab',
]

export const UI_SURFACE_GLOBS = UI_SURFACE_ROOTS.flatMap((root) => [
  `${root}/**/*.ts`,
  `${root}/**/*.tsx`,
])

export const UI_SURFACE_TEST_IGNORES = [
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*.test-utils.ts',
  '**/*.test-utils.tsx',
  '**/*.spec.ts',
  '**/*.spec.tsx',
]

/** Structural/media elements surfaces may render directly. */
const SURFACE_STRUCTURAL_ELEMENTS = new Set([
  'article',
  'aside',
  'canvas',
  'div',
  'footer',
  'form',
  'header',
  'img',
  'main',
  'nav',
  'section',
  'span',
  'time',
  'video',
])

/**
 * Non-UI graphics that remain surface-owned: the Clara brand mark and the two
 * data visualizations. Every other inline SVG belongs in @clara/ui.
 */
export const SURFACE_SVG_ALLOWLIST = [
  'apps/web/src/components/brand/clara-mark.tsx',
  'packages/lab/src/components/PipelineGraph.tsx',
  'packages/panel/src/components/traffic-card.tsx',
]

/** ARIA roles that make a layout element behave like a custom control. */
const FORBIDDEN_INTERACTIVE_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
])

/** Visual style keys that bypass the shared typography variants. */
const FORBIDDEN_INLINE_STYLE_KEYS = new Set([
  'font',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'textDecoration',
  'textTransform',
])

/** External UI libraries a surface may not import; use @clara/ui instead. */
export const SURFACE_UI_DEPENDENCY_PATTERNS = [
  /^radix-ui$/,
  /^@radix-ui\//,
  /^sonner$/,
  /^cmdk$/,
  /^class-variance-authority$/,
  /^@base-ui/,
  /^@headlessui\//,
  /^@ariakit\//,
  /^@chakra-ui\//,
  /^@mantine\//,
  /^@mui\//,
  /^antd$/,
  /^react-aria-components$/,
  /^@react-spectrum\//,
  /^styled-components$/,
  /^@emotion\//,
  /^tailwind-variants$/,
  /^tailwind-merge$/,
  /^clsx$/,
]

export function isSurfaceStructuralElement(name) {
  return SURFACE_STRUCTURAL_ELEMENTS.has(name)
}

export function isForbiddenInteractiveRole(role) {
  return FORBIDDEN_INTERACTIVE_ROLES.has(role)
}

export function isForbiddenInlineStyleKey(key) {
  return FORBIDDEN_INLINE_STYLE_KEYS.has(key)
}
