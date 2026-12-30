# Theme

## Summary

Clara chooses a color theme independently from light, dark, or system mode. It bundles
the Clara palette, whose violet accent matches the terminal app, and adds themes from
a JSON file, a pasted document, or the registry gallery; the registry also offers
Solarized, Tokyo Night, Gruvbox, Nord, Rose Pine, Catppuccin, and Aurora. Imported
themes are data, not CSS: only allowlisted color tokens are accepted, so a theme can
recolor the app but cannot inject a stylesheet. Optional `markdown-*` tokens recolor
Markdown headings, emphasis, links, code, quotes, lists, tables, and rules without
affecting the rest of the interface. An optional radius preset or custom pixel base
changes the shared corner shape without changing any CSS.

## User flow

1. Open **Settings → Appearance** and choose **Light**, **Dark**, or **System**.
2. Pick a palette from the swatch grid; Clara is bundled and imports join the grid.
3. Choose **Browse themes** to open the registry gallery. Filter by source or
   provider, preview a theme's light and dark variants, and choose **Import
   theme**. The file is fetched through the hub, checked against the registry
   hash chain, validated as theme data, and stored as a custom theme.
4. Choose **Import theme**, then upload a `.json` file or paste the JSON. The
   dialog reports problems while typing and previews the light and dark result
   once the document is valid.
5. Press **Add theme**; Clara stores it, selects it, and applies it immediately.
6. Remove a custom theme with its bin button. Removing the active theme falls
   back to Clara.
7. Reload Clara or return later; the selected palette and custom list are
   restored. `ctrl+shift+x` then `t` toggles light and dark without changing palette.
8. With **Theme** sync on, the custom list and selection appear on the other
   paired devices; see [sync](sync.md).

## Core business rules

1. **Mode and palette are independent.** Every palette supplies both variants.
2. **Clara is the hardcoded base.** `:root` and `.dark` in `tokens.css` define it, so
   the app has styles before JavaScript runs, before a hub is paired, and in standalone
   surfaces. Selecting Clara clears every inline token. Its stored id stays `default`;
   imported and registry palettes apply at runtime, and `data-theme` records the
   selected id but no longer selects a CSS block.
3. **An imported theme is never CSS.** The document is versioned JSON with a `name`,
   a `light` map, and a `dark` map. Keys must be known color tokens; values are hex
   colors, CSS color functions, or `var(--token)` pointing at another allowlisted
   token. Semicolons, braces, quotes, backslashes, `@`, `!`, control characters,
   `url()`, `attr()`, and every other CSS construct are rejected. Both variants are
   required and must set `background`, `foreground`, `primary`, and
   `primary-foreground`; other tokens fall back to Clara. Optional `markdown-*`
   tokens use the same value rules, including a common `markdown-heading` color and
   per-level `markdown-heading-1` through `markdown-heading-6` overrides. An optional
   top-level `radius` sets the corner base once for both modes: `sharp` (0px),
   `harness` (4px, the default), `soft` (8px), or a `px` length from 0px to 24px.
   Shape values are validated as lengths, never as CSS, and are not light/dark tokens.
4. **Markdown theming stays inside Markdown.** The web client's Markdown roots carry
   the `.markdown` scope, including collapsed inline summaries (`markdown-inline`),
   and Markdown file previews use the same renderer. Embedded Lab uses the same
   tokens; standalone Lab keeps its own fallbacks. Markdown CSS consumes them only
   under those scopes, so a theme cannot restyle headings, links, or code elsewhere.
5. **Limits.** A name is 48 characters, a value 120, a theme 16 KB, one device keeps 20
   custom themes, an import file is 64 KB, and the synchronized catalog is 60 KB. Ids
   are generated once as `custom-` plus eight hex characters and never come from the
   file, so an upload cannot shadow the bundled palette.
6. **Local first, sync opt-in.** The selection and custom list live in `localStorage`.
   With Theme sync on, the hub stores both keys plaintext and wins on a pull; the
   catalog applies before the selection so a theme that arrived with the id can
   resolve. Applying sets allowlisted custom properties inline on the document root; a
   mode observer swaps variants when `.dark` changes. A named radius preset sets
   `data-radius` on the root; a custom base sets it inline as `--radius-base`; Clara
   clears both back to the default harness base. Your message lines use the active
   palette's primary accent color.
7. **Registry themes are data too.** The gallery reads the verified catalog from the
   hub, never from a registry source directly. A shadowed theme is shown but cannot be
   imported. An unsigned theme can be imported, but the card warns that the hub
   verified the hash chain and not a signature. Importing reuses the custom-theme
   schema, id allocation, and limits. Import and gallery previews render a compact
   Markdown sample so Markdown colors are visible before importing.
8. **Hover and selection are background-only.** The shared `state-hover` and
   `state-selected` utilities paint a translucent foreground fill over the component's
   existing background. The fill follows the palette's `foreground`, so it stays visible
   even when a palette repeats a surface colour for both a panel and its usual
   highlight. Components do not use `muted`, `accent`, or `sidebar-accent` as state
   fills. These layers are not theme tokens and custom themes do not set them.

## Edge cases

- **Invalid JSON, token, or radius** — the dialog lists the failing paths and nothing is stored.
- **Registry theme shadowed** — a higher-priority source wins that coordinate; the
  gallery says so and disables **Import theme**. Raise the source's priority or remove
  the other source to import it.
- **Registry theme invalid** — the card shows the failing paths and nothing is stored.
- **Registry gallery empty or unreachable** — the gallery says no verified theme is
  available and points at the hub panel's **Store**. Import a file instead when the hub
  cannot be reached.
- **CSS injection or unsupported color** — values with declaration syntax, remote
  resources, unsupported references, or a color the browser rejects are refused before
  storage.
- **Oversized file or list** — the import is refused and existing themes are untouched.
- **Partial theme** — missing core tokens use Clara; unset Markdown tokens keep the
  surface defaults in both preview and app.
- **Theme removed on another device** — the next pull replaces the catalog; if the
  selected id is gone, Clara uses its base palette and repairs the selection on the
  next push.
- **Two devices add at once** — the catalog is one value and the hub's copy wins; the
  losing theme can be imported again.
- **Unknown stored value or unavailable storage** — Clara uses its base palette; an
  import reports that the browser could not store the theme.
- **Two tabs open** — a change in one tab updates the other through the storage event.
- **Name with control, bidi, or zero-width characters** — rejected so a theme cannot
  spoof another label.

## Out of scope

- A visual theme editor, export, or sharing from the UI.
- Importing VS Code, Neovim, or terminal schemes directly.
- Themeable fonts, font size, density, or Markdown typography; radius is limited to the base and corner roles.
- Per-Space, per-Project, per-thread, or per-agent themes.
- Theming diff colors or non-notification status colors.
- A conflict-resolution UI for two devices that edit the list at once.
- Custom theme selection in the standalone panel or standalone lab; they keep Clara,
  while embedded surfaces inherit the web client's theme.

## Known gaps

- The document `theme-color` and installed-app manifest background stay dark (`#0a0a0a`), so browser chrome may not match a light or custom palette.
- The Clara palette is written twice: `tokens.css` and the `default` entry in
  `themes.json` used for previews. A test compares both variants.

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Route: `/settings`; card: `src/components/settings/theme-card.tsx`; import dialog and preview: `custom-theme-dialog.tsx`, `use-theme-import.ts`, `theme-preview.tsx`; gallery: `theme-gallery-dialog.tsx`, `theme-gallery-card.tsx`, and `src/features/theme/theme-gallery.ts`
- Registry gallery data: the hub serves `GET /v1/themes` and `GET /v1/themes/:registryId/:provider/:product/:version/:file`; the browser reads them through `@clara/api-client`, never from a source URL. See [registry](../architecture/registry.md).
- Store and selection: `src/features/theme/color-theme.ts`; schema and tokens: `packages/theme/src/schema.ts`, `packages/theme/src/tokens.ts`; catalog: `packages/theme/src/themes.json` and `catalog.ts`
- Import document: `{ schemaVersion: 1, name, radius?, light, dark }`; both maps require `background`, `foreground`, `primary`, and `primary-foreground`. The guide's Settings page has a full example.
- Stored catalog: `{ "version": 1, "themes": [{ "id": "custom-…", "name", "radius?", "light", "dark" }] }`
- Storage keys: `clara.theme` (mode), `clara.colorTheme` (palette id), and `clara.customThemes` (catalog); all three are eligible for settings sync with Theme
- Root markers: `class="dark"` (mode), `data-theme="<id>"` (palette marker), `data-radius="sharp|harness|soft|custom"`; palette values and custom radius bases are inline `--<token>` properties, never a generated stylesheet
- Tokens: background, foreground, card, popover, primary, secondary, muted, accent, destructive, `status-*`, border, input, ring, `chart-1`–`chart-5`, and `sidebar-*`, each with `-foreground` where the palette uses one
- Radius: `--radius-base` (4px default) drives `--r-pane` (0px), `--r-trace` (0.5×), `--r-control` (1×), and `--r-popover` (1.5×) in `tokens.css`; `theme.css` exposes `rounded-pane|trace|control|popover`; presets set `data-radius` on the root
- Interaction layers: `--state-hover` and `--state-selected` in `packages/theme/src/tokens.css`, derived from `foreground`; `packages/theme/src/theme.css` exposes them as `state-hover` and `state-selected` utilities
- Optional Markdown tokens: `markdown-text`, `markdown-heading` and `markdown-heading-1`–`markdown-heading-6`, `markdown-strong`, `markdown-emphasis`, `markdown-strikethrough`, `markdown-link` and `markdown-link-hover`, `markdown-list-marker`, `markdown-quote` and `markdown-quote-border`, `markdown-code` and `markdown-code-background`, `markdown-code-block`, `markdown-code-block-background`, `markdown-code-block-header-background`, `markdown-code-block-border`, `markdown-code-label`, `markdown-table-border`, `markdown-table-header`, `markdown-table-header-background`, and `markdown-rule`
- Markdown surface styles: `apps/web/src/index.css` under `.markdown` and `.markdown-inline`, `apps/web/src/components/chat/markdown.tsx`, and `packages/lab/src/styles.css` under `.lab-root .markdown`; preview sample in `apps/web/src/components/settings/theme-preview.tsx`
- Mode provider: `src/providers/theme-provider.tsx` (wraps `next-themes`); panel/lab tokens alias the semantic tokens and inherit the web client them
- Registry palettes: Solarized Light/Dark, Tokyo Night Day/Night, Gruvbox Light/Dark, Nord Light/Dark, Rosé Pine Dawn/Main, Catppuccin Latte/Mocha, and the Aurora sample
- Clara is the hardcoded base palette in `tokens.css` and the `default` entry in `themes.json`
- Related: [sync](sync.md), [settings](settings.md), [shortcuts](shortcuts.md), [registry](../features/registry.md), [capabilities](capabilities.md)

</details>
