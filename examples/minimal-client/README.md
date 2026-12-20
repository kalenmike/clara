# Minimal Clara client

A framework-free Vite client that uses only `@clara/sdk`.

```bash
pnpm --filter @clara/example-minimal-client dev
```

Open <http://127.0.0.1:5180>, paste a browser pairing code from
`clara clients pair`, and press Connect. The example stores the device in
IndexedDB, lists projects, creates a thread in the first available project
location, sends a prompt, and logs live events.

For a relay deployment, set `VITE_CLARA_WS_URL` in the environment before
starting Vite.
