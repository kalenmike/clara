# Wake word

## Summary

Wake word starts voice input when a person says a configured wake phrase in Clara Desktop. It is off
by default, uses the local Blab server to listen on this computer, and never sends audio to the hub
or relay. For wake-started dictation, Clara opts in to Blab silence endpointing so speech finishes
on silence; manual microphone dictation keeps its push-to-talk/toggle flow, including hold-to-send.
An optional device-local setting sends a fresh wake-started draft after silence; it never sends
older drafts, and it is separate from the explicit manual hold gesture.

## User flow

1. Start Blab on the same computer with the wake extra and at least one openWakeWord-compatible
   model in `<config_dir>/models/`.
2. Enable and check **Voice input** in **Settings → Voice**. Wake word cannot turn on until
   voice input is ready.
3. Open **Settings → Voice → Wake word**. On a non-desktop client the card says wake word is
   not available on that device.
4. Choose the wake service (today Blab), then turn on **Use wake word**. Clara checks that Blab is
   reachable, wake detection is available, the required model is present, and voice input is ready.
5. Choose a discovered wake model and, if needed, adjust the detection threshold from Blab's
   capabilities.
6. Optionally turn on **Send automatically after wake dictation**. It is off by default and sends
   only a fresh draft with no attachments.
7. In an open thread, say the wake phrase. Clara starts normal voice input in the active composer
   and asks Blab to monitor speech, so the microphone button shows listening and the card shows
   monitoring.
8. Finish by quieting down: Blab ends wake started dictation on silence (or **no-speech**/maximum
   length) while Clara keeps the wake stream latched. You can also stop with the microphone or stop
   control. With automatic sending on, real silence after speech sends the fresh draft; otherwise
   review the words and send manually.

## Core business rules

1. Wake word is desktop-only and device-local under `clara.wakeWord` (`enabled`, `backend` default
   `blab`, `model`, `threshold`, `autoSend`), off by default, and never synced. It requires voice
   input to be enabled and ready.
2. Enabling runs a wake check against Blab and turns on only after it succeeds; failure leaves the
   switch off with the error and **Retry**. Models and threshold come from Blab's capabilities, with
   saved model/threshold fallback noted inline. Changing the model or service stops the listener,
   stops any wake-started dictation as appropriate, and re-checks before restarting.
3. The desktop shell reads Blab's own configuration and talks to the same Blab process, port, and
   token as speech output. The web client names only a backend ID and model ID and never sends a
   URL, token, path, or command. Blab detects wake phrases and endpointing events only; it knows
   nothing about Clara threads or composers.
4. A wake event starts the composer dictation through the microphone button's controller path. Words
   append to the active thread's draft; Send, Enter, and the send menu stay blocked while listening
   or finishing. Events are ignored while wake is paused, monitoring, dictating, or no composer is
   available. Duplicate wake events and duplicate terminal events for the same dictation generation
   are ignored. The wake setting never applies to manual microphone dictation; a manual hold sends
   only through its own explicit release gesture.
5. Wake-started dictation sends `monitor` instead of `pause`, so Blab keeps the wake stream open
   while listening for speech and silence. On terminal silence Clara asks that same controller to
   finish, as the stop control does, but calls `stop("silence")` only for the `silence` reason after
   speech. `no-speech`, `max`, manual stops, errors, cancellations, and wake failures never qualify
   for automatic sending. Blab stays latched until Clara sends `resume` exactly once after the
   dictation phase returns to idle, including manual stop, error, cancellation, unmount, or thread
   change. An automatic send keeps the phase `finishing` until the attempt settles, so wake cannot
   start another request early.
6. Manual microphone-button dictation while wake is listening keeps the existing `pause`/`resume`
   behavior and never uses `monitor`; wake releases the microphone before manual dictation and
   reopens wake listening afterward.
7. With **Send automatically after wake dictation** on, a wake-origin completion may use the
   composer's normal send path and guards. It requires a successful transcript, the `silence` finish
   reason, and a draft containing exactly the new spoken words with no files, editing, or waiting
   form; a spoken slash command is left in the draft. Existing text or attachments, edits during
   dictation, tap-finished manual dictation, and every other finish reason leave the draft
   untouched. A blocked or failed wake send stays in the draft with no automatic retry.
8. Audio is captured only while the listener is listening, is never stored or forwarded, and stays
   on the local machine. Only wake/control events carrying model, score, timestamp, speech, or
   silence metadata cross the Blab WebSocket. Blab suppresses detections while its speech output is
   playing.

## Edge cases

- **Blab missing, stopped, older without wake support, or missing the wake extra, model, or
  microphone** — the card or check reports Blab's reason; speech output continues when possible.
  Retry is offered.
- **Voice input turned off or its check fails** — the card explains that voice input must be enabled
  first and the wake switch cannot turn on.
- **Listener or monitor failure, or Blab goes away** — listening stops, any active wake-started
  dictation stops safely, a toast and card show the error, the setting stays on, and retry or
  reconnect restarts once without a hot loop or double handling.
- **Repeated wake phrase or concurrent/stale events** — wake is ignored while dictating or
  monitoring; duplicate terminal events are ignored for that generation, and events from an old
  listener or session cannot affect a new one. Blab debounces detections.
- **Silence, no speech, or maximum duration** — Blab emits a terminal `silence` event with its
  reason. Only `silence` after speech can auto-send; `no-speech` and `max` never do. **Speech while
  monitoring** keeps the stream latched until the terminal event.
- **Draft already in use** — If the composer already had text or attachments when wake started, or
  the person edits or attaches something while speaking, the words append and stay for review. A
  waiting form, editing a message, or a spoken slash command also leaves the draft untouched.
- **Manual stop, composer unmount, thread/tab change, or window reload/close** — wake-started
  dictation stops or cancels with no automatic send, late terminal events are ignored, and wake
  resumes once. The desktop shell releases the microphone and cancels any recording Clara started;
  disabling wake releases listening.
- **Automatic send blocked or fails** — existing send guards and error behavior apply; words stay in
  the draft and wake resumes after the attempt settles.
- **Blab speaks while listening** — predictions are suppressed and stale audio discarded until
  playback ends, then listening resumes.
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

- Setting: `clara.wakeWord` in `features/wake/wake-settings.ts` (`enabled`, `backend`, `model`,
  `threshold`, `autoSend`); selection/threshold fallback in `wake-selection.ts`.
- Feature module `apps/web/src/features/wake/`: `provider.ts` types and capability validation
  (including normalized `monitoring`, `speech`, and `silence` events), `desktop-provider.ts` Tauri
  bridge (`wake_monitor`), `wake-controller.ts` lifecycle/check/monitor/pause/resume/trigger,
  `wake-coordinator.tsx` app-root sync, `use-wake.ts` and `use-wake-settings.ts` hooks.
- Dictation sharing: `features/voice/dictation-controller.ts` publishes the active composer
  controller, phase changes, and successful completion metadata (`origin`, `finish`);
  `use-dictation.ts` drives it. The wake controller marks wake-origin before
  `input({type:"toggle"})`, sends `monitor` instead of `pause`, calls `stop("silence")` only for
  real silence after speech, keeps Blab latched while `finishing`, and sends `resume` once on idle.
  An asynchronous `onFinished` handler keeps `finishing` until its follow-up settles. Manual
  dictation stays on pause/resume and a plain stop.
- Automatic sending: `features/voice/wake-auto-send.ts` requires the setting, wake origin, silence
  finish, and a draft equal to the new spoken words with no files, editing, or waiting form; slash
  commands never auto-send. The composer passes that draft to its existing `sendNow` path with
  normal guards and leaves the draft on a blocker or failure.
- Settings card `components/settings/wake-word-card.tsx` under **Settings → Voice** after
  voice output; search entry `wake-word` in `features/settings/search.ts`.
- Desktop shell `apps/desktop/src-tauri/src/wake.rs`: `wake_check`, `wake_start`, `wake_monitor`,
  `wake_pause`, `wake_resume`, `wake_stop`, and normalized `wake-event` payloads (monitoring state
  and latched monitoring after silence); shared Blab config/error helpers live in `blab.rs`.
  `lib.rs` releases wake listening and page-owned recordings on page load/navigation, window close,
  or app exit.
- Blab (separate project): `GET /v1/wake/capabilities` and `WS /v1/wake` on the same server/token as
  speech; models in `<config_dir>/models/`; optional extra via `uv sync --extra wake`. The desktop
  sends `{"type":"monitor"}` (omitting `silenceMs` for Blab's default) after the wake phrase and
  `{"type":"resume"}` after dictation goes idle.
- Related: [voice input](voice-input.md), [voice output](voice-output.md), [desktop](desktop.md),
  [settings](settings.md)

</details>
