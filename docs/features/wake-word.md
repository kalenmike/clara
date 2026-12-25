# Wake word

## Summary

Wake word starts voice input when a person says a configured wake phrase in Clara
Desktop. It is off by default, uses the local Blab server to listen on this
computer, and never sends audio to the hub or relay.

## User flow

1. Start Blab on the same computer with the wake extra and at least one
   openWakeWord-compatible model in `<config_dir>/models/`.
2. Enable and check **Voice input** in **Settings → Preferences**. Wake word
   cannot turn on until voice input is ready.
3. Open **Settings → Preferences → Wake word**. On a non-desktop client the card
   says wake word is not available on that device.
4. Choose the wake service (today Blab), then turn on **Use wake word**. Clara
   checks that Blab is reachable, wake detection is available, the required
   model is present, and voice input is ready.
5. Choose a discovered wake model and, if needed, adjust the detection
   threshold from Blab's capabilities.
6. In an open thread, say the wake phrase. Clara starts the normal voice-input
   session in the active composer so the microphone button shows listening.
7. Stop with the existing microphone or stop control, review the words added to
   the draft, and send manually.

## Core business rules

1. Wake word is desktop-only, device-local under `clara.wakeWord`
   (`enabled`, `backend` default `blab`, `model`, `threshold`), off by default,
   and never synced. It requires voice input to be enabled and ready.
2. Enabling runs a wake check against Blab and turns on only after it succeeds;
   failure leaves the switch off with the error and **Retry**. Models and
   threshold come from Blab's capabilities, with a saved model/threshold fallback
   noted inline. Changing the model or service stops the listener, stops any
   wake-started dictation as appropriate, and re-checks before restarting.
3. The desktop shell reads Blab's own configuration and talks to the same Blab
   process, port, and token as speech output. The web client names only a backend
   ID and model ID and never sends a URL, token, path, or command. Blab detects
   wake phrases only; it knows nothing about Clara threads or composers.
4. A wake event starts the existing composer dictation through the same
   controller path as the microphone button: words append to the active thread's
   draft, nothing sends automatically, and Send, Enter, and the send menu stay
   blocked while listening. Events are ignored while wake is paused, dictation
   is active, or no active composer is available.
5. Wake pauses before any dictation session and resumes after it ends, cancels,
   or errors, including dictation started manually. Thread or tab changes keep
   the existing desktop cancellation behavior and resume wake afterward.
6. Audio is captured only while the listener is listening, is never stored or
   forwarded, and stays on the local machine; only wake events carrying model,
   score, and timestamp cross the Blab WebSocket. Blab suppresses detections
   while its speech output is playing.

## Edge cases

- **Blab missing, not running, or older without wake support** — the check
  explains the failure, the switch stays off, and **Retry** is offered.
- **Wake extra, model, or microphone missing** — the card shows Blab's reason;
  speech output continues to work when wake is unavailable.
- **Voice input turned off or its check fails** — the card explains that voice
  input must be enabled first and the wake switch cannot turn on.
- **Listener errors or Blab goes away while enabled** — listening stops, a toast
  and the card show the error, the setting stays on, and retry or reconnect
  restarts once without a hot retry loop.
- **Repeated wake phrase or concurrent events** — wake is ignored while
  dictation is active, and Blab debounces repeated detections.
- **Blab speaks while listening** — predictions are suppressed and stale audio
  is discarded until playback ends, then listening resumes.
- **Window reload, navigation, or close** — the desktop shell releases the
  microphone and ends the wake session; disabling wake does the same.
- **Non-desktop client** — the card says wake word is unavailable on that device.

## Out of scope

- Auto-endpointing or stopping dictation on silence
- A second wake phrase to stop dictation, barge-in, or interrupting speech
- Choosing a separate microphone for wake detection
- Training or shipping a model, including a "hey clara" model
- Browser Web Speech, hub, relay, adapter, or engine changes
- Silero VAD support (reported unavailable in Blab capabilities; follow-up)

## Technical appendix

<details>
<summary>Routes, data, and references</summary>

- Setting: `clara.wakeWord` in `features/wake/wake-settings.ts`;
  selection/threshold fallback in `wake-selection.ts`
- Feature module `apps/web/src/features/wake/`: `provider.ts` types and
  capability validation, `desktop-provider.ts` Tauri bridge, `wake-controller.ts`
  lifecycle/check/pause/resume/trigger, `wake-coordinator.tsx` app-root sync,
  `use-wake.ts` and `use-wake-settings.ts` hooks
- Dictation sharing: `features/voice/dictation-controller.ts` publishes the
  active composer controller and phase events; `use-dictation.ts` uses it, so
  wake triggers the same toggle path as the microphone button
- Settings card `components/settings/wake-word-card.tsx` under **Settings →
  Preferences** after voice output; search entry `wake-word` in
  `features/settings/search.ts`
- Desktop shell `apps/desktop/src-tauri/src/wake.rs`: `wake_check`,
  `wake_start`, `wake_pause`, `wake_resume`, `wake_stop` commands and normalized
  `wake-event` payloads; shared Blab config/error helpers live in `blab.rs`.
  `lib.rs` releases wake listening on page load/navigation, window close, and
  app exit.
- Blab (separate standalone project): `GET /v1/wake/capabilities` and
  `WS /v1/wake` on the same server/token as speech; models in
  `<config_dir>/models/`; install the optional extra with `uv sync --extra wake`
- Related: [voice input](voice-input.md), [voice output](voice-output.md),
  [desktop](desktop.md), [settings](settings.md)

</details>
