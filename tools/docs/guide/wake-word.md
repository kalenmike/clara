---
title: Wake word
description: Start voice input by speaking a wake phrase in Clara Desktop.
sidebar_position: 11.7
---

# Wake word

Wake word lets you start voice input in Clara Desktop by saying a wake phrase
instead of pressing the microphone button. It is off by default, available in
the desktop app only, and uses Blab on this computer. Audio is captured only
while listening, stays on this computer, and never goes to your hub or relay.

## Install Blab for wake word

Wake word uses the same Blab server as [voice output](voice-output.md); you do
not run a second server or install a second copy. In Blab's own project folder,
install the optional wake dependencies and start Blab:

```bash
uv sync --extra wake
uv run blab
```

Place at least one openWakeWord-compatible `.onnx` wake model in Blab's model
directory, `~/.config/blab/models/` by default (or under your Blab config
directory if you changed it). The model ID is the file name without `.onnx`.
Clara does not ship a wake model, and it does not require a particular wake
phrase. Check Blab's log or `GET /v1/wake/capabilities` if a model is not found.

Keep Blab running on the same computer as Clara Desktop, with a microphone
available.

## Turn on wake word

1. First enable **Voice input** in **Settings → Voice** and let its check
   pass. Wake word cannot turn on until voice input is ready.
2. Open **Settings → Voice → Wake word**. In a browser, PWA, or terminal,
   the card says wake word is not available on that device.
3. Choose the **Wake service** (today, Blab).
4. Turn on **Use wake word**. Clara checks that Blab is reachable, wake
   detection is available, a required model is present, and voice input is
   ready. If the check fails, the switch stays off and the card shows the error
   with **Retry**.
5. Choose a **Wake model** from the models Blab offers and, if needed, move the
   **Threshold** slider. A saved model or threshold that Blab no longer offers is
   replaced with a fallback and noted in the card.
6. Optional: turn on **Send automatically after wake dictation**. It is off by
   default. When on, silence after your wake-started speech sends the message
   only if the draft contains just those new words and no attachments. This wake
   setting never sends for manual dictation, an existing draft you added to,
   edits during dictation, or stopping the microphone yourself; those words stay
   in the draft. Holding the microphone or voice shortcut to send is a separate
   manual gesture described in [Dictate with voice input](composer.md#dictate-with-voice-input).
7. Open a thread and say your wake phrase. Clara starts the normal voice-input
   session in the active composer, so the microphone button shows listening.
   Clara asks Blab to monitor that speech, so pausing after you speak ends the
   wake-started dictation automatically while the dictation app finishes. You
   can also tap the microphone button or use the existing stop control to
   finish first. The words appear in the draft; they are sent automatically only
   in the fresh-draft case above.

The setting stays on this device and is never synced.

## Listening and privacy

- While wake word is on and voice input is ready, Clara listens only while the
  desktop app window is open, including when the window is unfocused or
  minimized. After a wake phrase, Blab monitors speech to finish wake-started
  dictation on silence while the stream stays open; Clara resumes wake listening
  only after the dictation session and any automatic send have settled. Manual
  microphone-button dictation still pauses wake listening first and resumes it
  afterward; it does not use speech monitoring.
- Changing the wake model or service stops listening and checks again before
  restarting. Turning wake word off, reloading or closing the window, or closing
  Clara releases the microphone and cancels a recording Clara started.
- Only wake events (model, score, and timestamp) leave Blab. Captured audio is
  never stored or sent to the hub or relay.
- While Blab is playing speech through voice output, wake detection is
  suppressed so Clara does not trigger on its own voice. Listening resumes when
  playback ends.

## Current limits

- Wake word is available in Clara Desktop only.
- Blab is the only wake service for now, and you must install its wake extra and
  place a model yourself.
- Wake word starts the existing dictation flow in the active composer.
  Wake-started dictation ends on Blab's silence endpointing (or by the
  microphone/stop control); the silence timing itself is not configurable in
  Clara and uses Blab's default. It does not stop on a second wake phrase,
  interrupt speech, or choose a separate microphone for wake detection yet.
  Manual microphone dictation still continues until you end it.
- Automatic sending is optional and applies only to a fresh draft started by the
  wake phrase and ended by silence after speech. No speech, maximum length,
  manual stops, errors, waiting questions, or spoken slash commands leave the
  draft for you. A blocked or failed send stays in the draft and is not retried
  automatically.
- A listening or monitoring error stops wake listening, stops any active
  wake-started dictation safely, shows an error, and keeps the setting on so you
  can retry. Be mindful of what you say near the microphone.
- Wake word settings do not sync between devices.

## Related

- [Settings](settings.md)
- [Voice output](voice-output.md)
- [The composer](composer.md#dictate-with-voice-input)
- [Desktop app](desktop.md)
