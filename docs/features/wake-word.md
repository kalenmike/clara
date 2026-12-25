# Wake word

## Summary

Wake word starts voice input when a person says a configured wake phrase in Clara
Desktop. It is off by default, uses the local Blab server to listen on this
computer, and never sends audio to the hub or relay. For wake-started dictation,
Clara opts in to Blab silence endpointing so the utterance finishes when speech
ends; manual microphone dictation keeps its existing push-to-talk/toggle flow.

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
   session in the active composer and asks Blab to monitor that speech, so the
   microphone button shows listening and the card shows monitoring.
7. Finish by quieting down: Blab ends wake-started dictation on silence (or
   **no-speech**/maximum length) and Clara keeps the wake stream latched only
   while the dictation app finishes. You can also stop with the existing
   microphone or stop control. Review the words added to the draft, then send
   manually; nothing sends automatically.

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
   wake phrases and endpointing events only; it knows nothing about Clara threads
   or composers.
4. A wake event starts the existing composer dictation through the same
   controller path as the microphone button: words append to the active thread's
   draft, nothing sends automatically, and Send, Enter, and the send menu stay
   blocked while listening or finishing. Events are ignored while wake is paused,
   monitoring, dictating, or no active composer is available. Duplicate wake
   events and duplicate terminal events for the same dictation generation are
   ignored.
5. Wake-started dictation sends `monitor` instead of `pause`, so Blab keeps the
   wake stream open while it listens for speech and silence. On terminal silence
   Clara stops that same wake-started dictation controller, the same action as the
   microphone stop control. Blab stays latched in monitoring after silence until
   Clara sends `resume`, which happens exactly once after the dictation phase
   returns to idle (including finishing, manual stop, error, cancellation,
   composer unmount, or thread change). No auto-send path exists.
6. Manual microphone-button dictation while wake is listening keeps the existing
   `pause`/`resume` behavior and never uses `monitor`; wake releases the
   microphone before manual dictation and reopens wake listening afterward.
7. Audio is captured only while the listener is listening, is never stored or
   forwarded, and stays on the local machine; only wake/control events carrying
   model, score, timestamp, speech, or silence metadata cross the Blab WebSocket.
   Blab suppresses detections while its speech output is playing.

## Edge cases

- **Blab missing, not running, or older without wake support** — the check
  explains the failure, the switch stays off, and **Retry** is offered.
- **Wake extra, model, or microphone missing** — the card shows Blab's reason;
  speech output continues to work when wake is unavailable.
- **Voice input turned off or its check fails** — the card explains that voice
  input must be enabled first and the wake switch cannot turn on.
- **Listener or monitor failure, or Blab goes away while enabled** — listening
  stops, any active wake-started dictation is stopped safely, a toast and the
  card show the error, the setting stays on, and retry or reconnect restarts once
  without a hot retry loop or double handling.
- **Repeated wake phrase or concurrent events** — wake is ignored while
  dictation is active or wake is monitoring, and duplicate terminal events are
  ignored for that generation. Stale events from an old session or listener
  cannot affect a new session. Blab debounces repeated detections.
- **Silence, no speech, or maximum duration** — Blab emits a terminal `silence`
  event with its reason; Clara stops wake-started dictation and resumes wake only
  after the dictation session is idle. Dictation wording still appends to the
  draft and is never sent automatically. **Speech while monitoring** keeps the
  wake stream latched; Clara waits for the terminal silence event.
- **Manual stop or composer/tab change before silence** — the wake-started
  dictation stops or cancels, any late terminal event is ignored, and wake
  resumes once after idle. Manual microphone dictation still pauses and resumes
  wake without using monitoring.
- **Blab speaks while listening** — predictions are suppressed and stale audio
  is discarded until playback ends, then listening resumes.
- **Window reload, navigation, or close** — the desktop shell releases the
  microphone, cancels the dictation recording, and ends the wake session; disabling
  wake does the same for wake listening.
- **Non-desktop client** — the card says wake word is unavailable on that device.

## Out of scope

- A user-facing silence duration setting in Clara (Blab uses its default)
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
  capability validation (including normalized `monitoring`, `speech`, and
  `silence` events), `desktop-provider.ts` Tauri bridge (`wake_monitor`),
  `wake-controller.ts` lifecycle/check/monitor/pause/resume/trigger,
  `wake-coordinator.tsx` app-root sync, `use-wake.ts` and `use-wake-settings.ts`
  hooks
- Dictation sharing: `features/voice/dictation-controller.ts` publishes the
  active composer controller and phase events; `use-dictation.ts` uses it, so
  wake triggers the same toggle path as the microphone button. The wake
  controller marks wake-origin before invoking `input({type:"toggle"})`, sends
  `monitor` instead of `pause`, calls the same controller's `stop()` on terminal
  `silence`, keeps Blab latched while the phase is `finishing`, and sends
  `resume` once on idle. Manual microphone dictation stays on the existing
  pause/resume path.
- Settings card `components/settings/wake-word-card.tsx` under **Settings →
  Preferences** after voice output; search entry `wake-word` in
  `features/settings/search.ts`
- Desktop shell `apps/desktop/src-tauri/src/wake.rs`: `wake_check`,
  `wake_start`, `wake_monitor`, `wake_pause`, `wake_resume`, `wake_stop`
  commands and normalized `wake-event` payloads, including monitoring state and
  latched monitoring after silence; shared Blab config/error helpers live in
  `blab.rs`. `lib.rs` releases wake listening on page load/navigation, window
  close, and app exit.
- Blab (separate standalone project): `GET /v1/wake/capabilities` and
  `WS /v1/wake` on the same server/token as speech; models in
  `<config_dir>/models/`; install the optional extra with `uv sync --extra wake`.
  The desktop sends `{"type":"monitor"}` (omitting `silenceMs` to use Blab's
  default) after the wake phrase and `{"type":"resume"}` after dictation goes
  idle.
- Related: [voice input](voice-input.md), [voice output](voice-output.md),
  [desktop](desktop.md), [settings](settings.md)

</details>
