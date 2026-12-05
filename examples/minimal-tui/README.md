# Minimal Clara terminal client

A small, copyable, line-oriented terminal client built with only `@clara/sdk`
and Node built-ins. It pairs a device, lists Spaces and projects, opens a
session, hydrates the transcript, streams events, sends prompts, and answers
permission requests.

This example is also the Node-only proof for the SDK: `tsconfig.json` sets
`lib: ["ES2023"]` and `types: ["node"]` with no DOM lib. The SDK source is
authored for browser clients, so `src/dom-types.d.ts` maps the few ambient DOM
names it references (`BufferSource`, `RequestInfo`, `requestAnimationFrame`, and
a `TextDecoder` overload) to their Node equivalents. Node 22 supplies WebCrypto
and the global WebSocket.

## Offline self-check

```bash
pnpm --filter @clara/example-minimal-tui start -- --self-check
```

This encodes a fake pairing payload, decodes it again, checks every field and
`PROTOCOL_VERSION`, and reports the Node version and global WebSocket support.
It never contacts a hub and never prints a real credential.

## Pair and run

Start the hub, then print a pairing code:

```bash
clara pair hub
```

Pair this terminal client with the code:

```bash
pnpm --filter @clara/example-minimal-tui start -- --pair "<code>"
```

The device is written to the SDK's file store. Later runs boot from it:

```bash
pnpm --filter @clara/example-minimal-tui start
```

The default store is `$CLARA_DEVICE_STORE` when set, otherwise
`$XDG_STATE_HOME/clara/device.json` or `~/.local/state/clara/device.json` on
POSIX, and `%LOCALAPPDATA%\clara\device.json` on Windows. Pass `--store <path>`
to use a different file. The store holds a device key, so keep it private and
never commit it.

## Options

| Option           | Meaning                                                          |
| ---------------- | ---------------------------------------------------------------- |
| `--pair <code>`  | Pair a new device with a `clara1_` code or pairing link.         |
| `--store <path>` | Device file path. Defaults to the SDK state directory.           |
| `--ws <url>`     | Override the relay endpoint (`ws://` or `wss://`).               |
| `--space <id>`   | Select a Space instead of the first one with a project location. |
| `--project <id>` | Select a Project inside the Space.                               |
| `--session <id>` | Open an existing session instead of the most recent one.         |
| `--new`          | Create a new session in the selected project.                    |
| `--self-check`   | Run the offline checks and exit.                                 |
| `--help`, `-h`   | Show usage.                                                      |

Without `--new` or `--session`, the client opens the most recently updated
session in the Space, and creates one if none exists.

## Commands

| Command        | Meaning                                         |
| -------------- | ----------------------------------------------- |
| `<text>`       | Send a prompt to the session.                   |
| `/help`        | Show the command list.                          |
| `/interrupt`   | Interrupt the active run.                       |
| `/pending`     | List pending permission requests.               |
| `/allow <id>`  | Allow the request once.                         |
| `/always <id>` | Always allow the request in this session.       |
| `/reject <id>` | Reject the request.                             |
| `/exit`        | Interrupt a busy session, disconnect, and quit. |

Ctrl+C interrupts a busy session and quits; a second press forces an immediate
exit.

Output stays line-oriented: live assistant text, reasoning, and tool events are
printed as complete lines rather than a full-screen ANSI UI. The input line is
not continuously redrawn, but asynchronous event output can still interleave
with the prompt while you type.
