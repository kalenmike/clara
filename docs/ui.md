---
title: Shared UI components
---

# Shared UI components

`packages/ui` (`@clara/ui`) is the single source of truth for the visual
primitives used by the web client, the hub panel, and Clara Lab. It is a
source-only workspace package: consumers compile its TypeScript and Tailwind
classes, and the package owns no document styles or build step.

The package owns the visual appearance of every component it exports, including
the Sonner toast skin, in component code and classes. Host stylesheets own
document and shell concerns, plus placement: where a surface mounts a shared
component (for example, the web app positioning a global toaster below its
header, while the panel places its toaster bottom-right).

## Layout

```text
packages/ui/
  components.json      shadcn CLI routing and aliases
  src/
    blocks/            larger shared compositions
    components/        shadcn/radix primitives
    lib/utils.ts       cn()
    lib/thread-status.tsx  shared thread status mark and labels
    lib/ui-size.ts     interface size steps, storage, and document apply helper
    patterns/          Clara-specific composites
```

Exports are explicit subpaths:

```text
@clara/ui/components/button
@clara/ui/components/card
@clara/ui/components/select
@clara/ui/components/table
@clara/ui/components/typography
@clara/ui/lib/utils
@clara/ui/lib/thread-status
@clara/ui/lib/ui-size
@clara/ui/patterns/status-badge
@clara/ui/patterns/section-card
@clara/ui/blocks/thread-sidebar-row
```

There is deliberately no package barrel. Each surface imports only the
components its route uses, so a new pattern cannot pull every primitive into a
route chunk.

## Primitives

`src/components` holds the shadcn set plus the shared controls that do not come
from the CLI: alert, avatar, badge, button, card, checkbox, collapsible, command,
dialog, dropdown menu, file input, input, input group, label, native dialog,
popover, radio group, scroll area, select, separator, sheet, skeleton, slider,
sonner, switch, tabs, textarea, and tooltip. The style is the `radix-nova` preset
and the components use the web client's sizes.

`file-input` is the shared file picker wrapper; hidden `<input type="file">`
elements do not belong in a surface. `native-dialog` is the shared top-layer
`<dialog>` wrapper for flows that must sit above portalled selects; prefer the
ordinary `Dialog` everywhere else.

`DialogContent` caps itself to the viewport and scrolls vertically when its
content is taller, while `DialogFooter` stays pinned to the bottom of the dialog
with an opaque background and the close control stays above scrolled content.
Dialogs do not need their own height cap or vertical scrolling. `ScrollArea`
clips at its frame and lets the viewport fill the remaining space, so `max-h-*`,
fixed heights, and `flex-1 min-h-0` all constrain the scrollable area instead of
letting content paint past the frame.

Tooltips paint the `--popover` surface (`bg-popover text-popover-foreground`)
with the same ring and shadow as popovers and dropdowns, so they follow the
active palette and mode instead of inverting to a light chip in dark mode.

`Tabs` has one shared look across surfaces: the selected trigger paints a
`--primary` tint with primary text and icon and uses `rounded-control` so the
active theme radius applies. Both orientations sit on a muted rounded rail with
default inset padding, so the selected tab floats inside it. Horizontal lists
divide adjacent unselected triggers with the shared `Separator`; vertical lists
omit the separators. `TabsTrigger` takes an optional `icon` and optional
children; icon-only triggers need an accessible name through `aria-label` or
`aria-labelledby`. `TabsList` inserts the horizontal separators itself; pass
`separators={false}` when items are composite wrappers with their own actions.
Trigger state follows `aria-selected`, so a list keeps its selected styling when
portalled outside the root.

The one theme-coupled component is `sonner`. The shared `Toaster` takes a
`theme` prop; the web client maps next-themes to it in
`apps/web/src/components/sonner.tsx`, and hosts set their own `position` when
they mount toasts (the panel mounts its toaster bottom-right). The shared
component owns the toast surface treatment: toasts paint the
`--popover` surface with `--popover-foreground` text and `--border`, draw the
bottom edge and icon color from `--primary` (or `--destructive` for errors) so
a type never introduces a status hue the palette did not choose, color
descriptions with `--muted-foreground`, and set the pointer cursor and shadow.
The bottom edge is a left-to-right sweep over the toast's dismiss duration,
paused with Sonner's timer and frozen on dismissal. Hosts configure only theme
and position.

Popups portal to `document.body` by default. That includes `SelectContent`,
whose menu then paints behind a native `<dialog>` opened with `showModal()`:
the modal lives in the browser's top layer, and no z-index can lift a sibling
portal above it. Pass the dialog element as the select's `container` so the menu
mounts inside the top layer. The harness pairing flow does this through its
`HarnessSelectPortalProvider`; apply the same pattern to any new select inside a
native modal.

## Typography

`src/components/typography.tsx` owns the shared type scale and semantic text
elements. Surfaces do not style raw headings, paragraphs, labels, links, lists,
quotes, or code directly.

| Export                                                     | Use                                                                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `Heading`                                                  | Semantic `h1`–`h6` via `level`; maps levels to the shared scale and accepts a `variant` override                                  |
| `Text`                                                     | Paragraph or inline copy via `as="p" \| "span" \| "div"` with `variant`, `tone`, `weight`, `font`, `italic`, and `overline` props |
| `TextLink`                                                 | Link styling with `asChild` for router links and `inline`/`quiet` variants                                                        |
| `Strong`, `Em`, `Mark`, `Del`, `InlineCode`, `Kbd`         | Semantic inline text elements                                                                                                     |
| `List`, `ListItem`                                         | Ordered or unordered lists; `plain` removes markers for navigation and layout lists                                               |
| `Blockquote`, `CodeBlock`                                  | Quoted and preformatted content; `CodeBlock` accepts a label and header actions                                                   |
| `DescriptionList`, `DescriptionTerm`, `DescriptionDetails` | Semantic `dl`/`dt`/`dd` structures                                                                                                |

Use the existing `Label` control for form labels, `Separator` for horizontal
rules, and the `table.tsx` primitives (`Table`, `TableContainer`, `TableHeader`,
`TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`) for tabular
data. Layout wrappers (`div`, `section`, `main`, `header`, etc.) stay local.

The semantic `variant` tokens are `micro` (10px), `caption` (12px), `body`
(14px), `reading` (16px), `heading` (18px), `title` (20px), and `display` (24px);
`inherit` leaves the surrounding size alone. Heading levels map to
`display`, `title`, `heading`, `reading`, `body`, and `caption` for H1–H6. Font
families map to `--font-sans`, `--font-heading`, `--font-display`, and
`--font-mono`. Tones map to the semantic foreground tokens: `default`, `muted`,
`destructive`, `primary`, and `inherit`. Controls expose semantic size props
(for example `Label variant`, `Badge size`, and `Table size`) instead of
surface-level font-size classes.

Markdown renderers map their ReactMarkdown component hooks to these primitives
and keep only behavior-specific CSS: thread text scaling, theme variable
overrides, selection, find highlighting, and speech highlighting. The shared
components still render semantic `h1`–`h6`, `p`, `ul`/`ol`/`li`, `blockquote`,
`pre`/`code`, and table elements so existing markdown hooks can target them.

## Icons

The web client, hub panel, and Clara Lab draw icons from Phosphor Icons
(`@phosphor-icons/react`). Each surface mounts `IconProvider` from
`@clara/ui/patterns/icon-provider` at its root; it uses the `light` weight, keeps
the old 24px default, and marks icons decorative by default. Override `weight`,
`size`, or `aria-hidden` on an icon only when that icon is a real exception.
Both `components.json` files declare `"iconLibrary": "phosphor"`, so
`pnpm dlx shadcn@latest add <component>` emits Phosphor imports. Brand marks
stay hand-drawn SVG; the lab's hand-drawn `Icon` set uses the same 1px
stroke.

## Patterns

`src/patterns` holds the composites the three surfaces share:

| Pattern              | Use                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `StatusBadge`        | Neutral, success, warning, danger, and info badges from `--status-*`                                      |
| `Notice`             | Inline success, warning, danger, or info message with an icon                                             |
| `EmptyState`         | Dashed empty panel with optional title, description, and action                                           |
| `KeyValue`           | Label to value row used by detail lists                                                                   |
| `InfoTip`            | Supporting facts for a block, opened by mouse hover, tap, or keyboard; wrap only non-interactive content  |
| `CopyButton`         | Clipboard action with Copied and Failed states                                                            |
| `ConfirmDialog`      | Destructive or pending confirmation dialog with Cancel/Confirm actions                                    |
| `SectionCard`        | Card with title, inline action, description, icon, control, notice, and disclosure                        |
| `SidebarSection`     | Sidebar/panel disclosure section with title, icon, metadata, trailing actions, and panel/sidebar variants |
| `HostResourceDevice` | Host header, connection type, CPU/memory/disk bars, offline/error states, and child rows                  |

`SectionCard` is built on `Card`, so panel cards, lab sections, and web cards
share the same surface, radius, and spacing. It supports `as="section"` and
`as="aside"` for semantic wrappers and `collapsible` for disclosure sections.

## Blocks

`src/blocks` holds larger shared compositions that assemble primitives and
patterns into a surface-ready piece. Blocks keep navigation, data fetching, and
host-specific interactions out of `packages/ui` through callback and render props.

- `ThreadSidebarRow` renders a sidebar thread row with title, optional project
  label and separator, compact age, saved marker, status mark, and
  selected/bulk-selected/dimmed states. It reveals the quick archive control on
  hover or focus through `supportsHover`, accepts `renderLink` for router
  anchors, and `renderDetailsTrigger` for a host popover trigger. The web client
  composes the row with React Router, its context menu, swipe gesture, archive
  hook, and rich thread-details hover card in its own wrapper.

The shared `ThreadStatusIcon` and status helpers in `lib/thread-status.tsx` own
the mark size, label, tone, fill, and live-pulse behavior. The web app's
attention palette and `thread-status` helpers reuse the same visuals so sidebar
rows, composer tabs, and space rows cannot drift.

The dev UI's Blocks group currently lists `HostResourceDevice` and
`ThreadSidebarRow`.

## Interface size

The root font-size carries the user's Interface size step through
`html[data-ui-size]` (`extra-small` 87.5%, `small` 93.75%, `default` 100%,
`large` 112.5%, `extra-large` 125%). Shared kit geometry, spacing, icon
values, and typography use rem utilities so they scale together. Text tokens
also resolve through `--text-scale`, so the thread message text size composes
with the global step. Radius roles, borders, rings, outlines, and shadows stay
in fixed px so they remain crisp. `pnpm check:sizing` rejects arbitrary px
layout utilities in `packages/ui`; surfaces convert layout values from the
16px design base to rem. Standalone Clara Lab stores and applies the same
preference and exposes the same control in its Settings view.

## Radius

Corner shape comes from one themeable base and four semantic roles, exposed as
Tailwind utilities and CSS variables:

| Role    | Utility / variable                     | Value        | Use                                                        |
| ------- | -------------------------------------- | ------------ | ---------------------------------------------------------- |
| pane    | `rounded-pane` / `var(--r-pane)`       | `0px`        | Full-bleed panes and deliberate square splits              |
| trace   | `rounded-trace` / `var(--r-trace)`     | `0.5 ×` base | Small nested elements: kbd, checkbox, chips, tooltip arrow |
| control | `rounded-control` / `var(--r-control)` | `1 ×` base   | Buttons, inputs, selects, tabs, badges                     |
| popover | `rounded-popover` / `var(--r-popover)` | `1.5 ×` base | Cards, dialogs, menus, popovers, toasts, notices           |

The base defaults to `4px` (`harness`); `data-radius="sharp"` is `0px` and
`"soft"` is `8px`. Themes may set radius to a preset or a `0px`–`24px` base.
True circles keep `rounded-full`; deliberate squares keep `rounded-none`.
Components consume roles instead of raw Tailwind radius scales or CSS lengths,
and `pnpm check:radius` rejects legacy classes, arbitrary radius values, and
raw `border-radius` declarations in the shared UI surfaces.

## Brand assets

The Clara wordmark and mark live with the web client:

- `apps/web/src/components/brand/clara-wordmark.tsx` sets `Clara` in Fraunces
  through `--font-display`. Only the wordmark uses the display face; UI text
  stays in Geist.
- `apps/web/src/components/brand/clara-mark.tsx` is the aperture mark. It draws
  inline with `currentColor`, so imported palettes keep it in their own color.
  Under the bundled Clara palette it instead strokes with the left-to-right
  violet-to-teal ramp from the `index.html` sprite, matching the TUI logo and the
  installable badge; the `clara-mark` rule in `apps/web/src/index.css` selects it.
- `apps/web/public/clara-mark.svg` and `clara-mark-dark.svg` are the monochrome
  sources for the docs navbar. `clara-mark-badge.svg` is the gradient badge for
  installable icons, `clara-mark-badge-maskable.svg` is its full-bleed variant,
  and `clara-mark-badge-small.svg` is the heavier favicon cut.

Run `pnpm task icons` after editing an SVG. It renders the favicon, Apple touch
icon, PWA 192/512/maskable icons, the 1024px Tauri source, and the docs copies.
Run `pnpm task desktop icons` after that when the desktop icon set should change.

## Host requirements

Every host imports `@clara/theme` and scans the package from its Tailwind entry:

- Web: `apps/web/src/index.css` scans `packages/ui`, `packages/panel`, and
  `packages/lab`, because the bundled panel and desktop lab live in the web
  stylesheet.
- Served panel: `packages/panel/src/styles/standalone.css` scans the panel and
  UI packages.
- Standalone lab: `packages/lab/src/standalone.css` imports the Tailwind theme
  and utilities layers without preflight, then scans the lab and UI packages.
  Preflight is omitted because the workbench already owns its element resets.

The package must not import `tailwindcss`, style `html`/`body`, or ship a CSS
file. Those belong to the host surface. Shared presentation lives in `@clara/ui`
component classes instead. Host stylesheets own document and shell concerns and
placement (for example, the web app's top offset for a top-positioned toaster
below its header, or the panel's bottom-right toaster position). Host
stylesheets must not target shared component internals, such as
`[data-sonner-toast]`, to define the shared visual skin; changing how a shared
component looks means changing the UI kit, not a surface stylesheet.

The desktop container build copies workspace manifests and sources explicitly.
Keep `packages/ui/package.json` and `packages/ui` in
`infra/docker/desktop.Dockerfile` whenever the desktop surface uses the shared
components.

## Adding or changing a component

Add shadcn components from the app or package workspace:

```bash
cd packages/ui
pnpm dlx shadcn@latest add <name>
```

`packages/ui/components.json` and `apps/web/components.json` both point the CLI
at `@clara/ui/components` and `@clara/ui/lib/utils`, and at
`packages/theme/src/theme.css` for tokens. Keep the generated component aliases
intact.

When a second surface needs the same composition, put it in `src/patterns`
rather than copying markup into the panel or lab; a larger assembly of those
pieces belongs in `src/blocks`. When a surface needs a new typography or
semantic text primitive that the shared props cannot express, extend
`src/components/typography.tsx` or add a new kit module with a colocated demo
and import it; never recreate the element locally. Surface-specific layout,
trees, segmented controls, and shell frames stay in their own package.

## Demos and the dev UI root

Every module in `src/components`, `src/patterns`, and `src/blocks` has a
colocated `<name>.demo.tsx` with a default-exported, prop-less React component
that shows its primary states. The coverage test in
`apps/web/src/dev/ui-kit/coverage.test.ts` fails when a module has no demo or a
demo is orphaned, so adding a component includes adding its demo.

A demo can also attach flat state previews to its default export:
`Object.assign(Demo, { states: [{ label, render }] })`, where each `render` is a
prop-less component. The kit card renders those states below the interactive
demo as labelled, inert tiles with their own error boundaries, so popup
surfaces can be inspected on the page without opening them. Popup and overlay
demos should provide these states and build them from the shared surface
classes in `packages/ui/src/lib/surface-skins.ts` rather than copying the popup
skin, so the flat specimens stay in sync with the live components.

Run `pnpm dev:web` and open `/__ui` for the standalone dev-only UI root. It
auto-discovers the component, pattern, and block modules, renders each demo
inside an error boundary, lists exports, and supports search. Its left sidebar
starts with an always-visible search box, then lists the
Typography, Colors, and Icons views, then a Components section that shows every
component and groups them into Primitives, Composites, and Blocks from the
curated mapping in `categories.ts`. The sidebar lists each component under its
group; selecting a group or module filters the scrollable main pane, and search
filters both the sidebar tree and the main pane across all components. The
header's settings icon opens one modal with light/dark mode, the color theme,
corner radius, and a five-stop interface size preview. The palette list
previews the bundled Clara palette plus every palette in
`apps/registry/themes/clara/`, loaded from those files at dev time rather than
copied; the preview choices stay local to the kit. The views open a Typography
specimen (H1-H6, paragraphs, fonts, weights, and the UI size scale), a Colors
view listing every theme color token with a live swatch and value, and an Icons
view listing every distinct Phosphor icon imported by shared UI, web, panel, and
lab production code. The first two follow the selected theme and mode. The icon
list is generated from real import declarations by
`pnpm --filter @clara/web icons:catalog`; a coverage test fails when it drifts,
and the view loads only when selected so opening the kit does not load every
icon. Icons preview with the provider defaults and carry badges showing which
surface imports them. The kit has no hub or auth providers. It loads its own `ui-kit.css` (theme, utilities, and a full-viewport
shell) instead of the web client's `index.css`, so app-shell layout changes do
not affect it. The Vite dev server serves it from `ui.html`; the production
build never reads `ui.html` and `check-bundle.mjs` rejects the
`data-clara-ui-kit` marker if it ever leaks into an artifact.

## Rules

- Import from `@clara/ui/components/*`, `@clara/ui/patterns/*`,
  `@clara/ui/blocks/*`, or `@clara/ui/lib/*`; do not reach into another
  surface's source tree.
- Web, hub panel, panel, and lab compose UI from the shared kit and structural
  layout only. The surface policy lives in `tools/cli/src/lib/ui-surfaces.mjs`
  and applies one root list to ESLint, manifest checks, and the radius guard.
  Surfaces may render only structural/media elements (`article`, `aside`,
  `canvas`, `div`, `footer`, `form`, `header`, `img`, `main`, `nav`, `section`,
  `span`, `time`, and `video`) or shared components. Every other intrinsic
  element is an error: controls, typography, tables, lists, disclosure and
  field primitives, editable elements, and UI icons. The dev UI root under
  `apps/web/src/dev/ui-kit` follows the same rule. Tests are excluded.
- Surfaces may not turn layout elements into controls with interactive ARIA
  roles (`button`, `tab`, `checkbox`, `switch`, `radio`, `option`, `menuitem`,
  `combobox`, `slider`, `textbox`, and similar roles), `contentEditable`, or
  React dynamic element factories (`createElement`, `cloneElement`, and the JSX
  runtime). Inline styles may not set typography keys.
- UI libraries are kit-only. ESLint and `check:boundaries` reject direct
  imports and surface manifest dependencies for `sonner`, `cmdk`, `radix-ui`,
  `@radix-ui/*`, `class-variance-authority`, Base UI, Headless UI, Ariakit,
  Chakra, Mantine, MUI, Ant Design, React Aria, styled-components, Emotion,
  `tailwind-variants`, `tailwind-merge`, and `clsx`. Reach into the kit only
  through its exported component, pattern, block, and lib subpaths.
- Disclosure, field grouping, and input suggestions use
  `@clara/ui/components/disclosure`, `@clara/ui/components/field-set`, and
  `@clara/ui/components/suggestion-input` instead of raw `details`, `fieldset`,
  or `datalist` markup. Inline SVGs are reserved for the Clara brand mark and
  the two data-visualization files named in the shared policy; UI icons come
  from `@clara/ui` or the approved Phosphor set. If no shared component fits,
  add it to `packages/ui` first, with a demo, then import it. Layout remains
  surface-owned and uses semantic tokens and the radius roles.
- Use `@clara/ui/components/typography` for headings, copy, links, lists,
  quotes, and code, `@clara/ui/components/label` for form labels,
  `@clara/ui/components/separator` for rules, and
  `@clara/ui/components/table` for tables. Do not add surface-local wrappers
  that only rename a kit component; extend the kit API instead.
- Never write direct font-size utilities in surface code, including the
  semantic `text-micro` through `text-display` classes, legacy Tailwind size
  classes, arbitrary sizes such as `text-[10px]`, or responsive variants of
  those classes. Use the shared typography variants and control size props.
  Color utilities such as `text-muted-foreground` remain allowed. Tailwind
  exposes only the semantic `--text-micro` through `--text-display` tokens from
  the shared theme.
- Use the shared semantic tokens (`--background`, `--card`, `--border`,
  `--status-*`) instead of hardcoded palette colors.
- Paint hover with `state-hover` and selected, focused, or open controls with
  `state-selected`, not `bg-muted`, `bg-accent`, or `bg-sidebar-accent`; those
  palette tokens can equal the surface behind the control. Both utilities paint a
  foreground-derived background fill only.
- Keep the web sizes in every surface. Panel and lab density comes from the
  surrounding layout, not from a second set of primitives.
- Do not add a wrapper component that only renames a shared component. Extend
  the shared API instead.
- Do not add global element selectors such as `.surface button` or
  `.surface textarea`; style shared controls through their props and classes.
