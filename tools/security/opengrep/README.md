# OpenGrep security rules

Clara runs [OpenGrep](https://www.opengrep.dev) against a small, project-specific
ruleset. The rules cover the invariants that matter most in this repository:
committed credentials, browser injection, credential storage, command and SQL
injection, constant-time secret comparison, TLS verification, AES-GCM nonce
handling, and the relay's end-to-end encryption boundary.

OpenGrep is an external binary and is not installed by `pnpm install`. Install
OpenGrep 2.x from the project site and check it with:

```bash
opengrep --version
```

## Commands

```bash
pnpm check:security        # scan the checkout; exits 1 on any finding
pnpm check:security:rules  # validate the rule files themselves
```

`pnpm check:security` runs from the repository root:

```bash
opengrep scan \
  --config tools/security/opengrep/rules \
  --no-rewrite-rule-ids \
  --error \
  .
```

`--no-rewrite-rule-ids` keeps the rule IDs stable so a `nosemgrep` comment can
name a rule directly. `--error` makes findings fail the command. Ignored paths
such as `dist`, `.turbo`, and the Rust target directory are skipped through the
repository's `.gitignore`.

The security scan is deliberately **not** part of `pnpm check`. A checkout
without the OpenGrep binary can still run the normal verification suite. CI can
add a separate job that pins an OpenGrep release and uploads SARIF later.

## Layout

```text
rules/
  secrets.yml  committed private keys and provider tokens
  web.yml      browser HTML sinks, eval, localStorage, VITE_ variables, logs
  server.yml   child processes, SQL, timing, TLS, hub logs
  crypto.yml   nonces, ciphers, randomness, hashing
  clara.yml    relay and E2EE invariants
```

Every rule has an id in the form `clara-<area>-<name>` and carries `category`,
`confidence`, `cwe`, and `owasp` metadata. All rules use `severity: ERROR`;
tighten a noisy rule instead of lowering its severity.

## Suppressing a finding

Suppress a finding only when the flagged line is safe and the reason is clear.
Put the comment on the line above the finding:

```ts
// nosemgrep: clara-web-eval -- the value is not user-controlled
```

Use `# nosemgrep: <rule-id>` in YAML, shell, or other comment styles. Prefer
fixing the code; a suppression is a documented exception, not a way to clear the
build.

## Initial baseline

The first scan reports one real finding:

```text
apps/hub/server/src/harness/store.ts
clara-server-timing-compare: if (token !== input.pairToken)
```

That pairing-token comparison is intentionally left for a follow-up. Fix it with
a constant-time comparison, or suppress it with a written justification, then
update this section.

## Adding a rule

1. Add the rule to the matching file, or create a new file if it covers a new
   area.
2. Use a stable `clara-<area>-<name>` id and fill in the metadata fields.
3. Keep the pattern specific enough that the current tree scans clean, except
   for a documented baseline finding.
4. Run `pnpm check:security:rules` and then `pnpm check:security`.
