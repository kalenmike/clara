# Registry themes

Registry themes are additional palettes for Clara. The bundled Clara palette
stays in `@clara/theme`; this directory carries the other official palettes and
feeds the `themes` section of the static registry.

## Add a theme

1. Create `clara/<id>.json`. The file name is the registry product id and must
   be lowercase letters, numbers, or dashes.
2. Use the `@clara/theme` document schema:

   ```json
   {
     "schemaVersion": 1,
     "version": "1.0.0",
     "name": "Aurora",
     "light": {
       "background": "#f7fbfa",
       "foreground": "#173331",
       "primary": "#0f766e",
       "primary-foreground": "#f7fbfa"
     },
     "dark": {
       "background": "#091b1a",
       "foreground": "#d9f2ec",
       "primary": "#5eead4",
       "primary-foreground": "#052e2b"
     }
   }
   ```

   `background`, `foreground`, `primary`, and `primary-foreground` are required
   in each variant. Every value must be a colour or a `var(--token)` reference
   to another allowlisted token. The optional `version` field defaults to
   `1.0.0`; omit `id` and let the file name define it.

3. Run `pnpm --filter @clara/registry-site test` and
   `pnpm --filter @clara/registry-site build`. The build validates every file
   with `@clara/theme` and fails on an unknown token, an unsafe value, or a
   duplicate id.

The generated tree is:

```text
v1/providers/clara/themes/index.json
v1/providers/clara/themes/<id>/index.json
v1/providers/clara/themes/<id>/<version>.json
v1/providers/clara/themes/<id>/<version>/themes/<id>.json
```

The version manifest lists the theme file and its SHA-256. The client downloads
the file through the registry source client, so a theme update is an immutable
versioned file rather than a mutable stylesheet.
