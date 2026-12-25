---
title: Voice output
description: Read assistant replies aloud with a speech service on your computer.
sidebar_position: 11.6
---

# Voice output

Voice output reads assistant replies aloud in the desktop app and highlights
each word as it is spoken. It is off by default, available in Clara Desktop
only, and stays on this computer. Audio plays on your computer and never goes
to your hub or relay.

## Install and start Blab

Voice output uses Blab, a separate speech server that you install and run
yourself. It is not bundled with Clara, the desktop app, or the hub. Blab needs
Python 3.11 or newer and `uv`, plus an audio output device.

In Blab's own project folder, install it with its speech dependencies and start
it:

```bash
uv sync --extra kokoro
uv run blab
```

Blab listens on `127.0.0.1:8880` by default. On its first start it creates its
own configuration and access token; Clara finds them automatically. You do not
need to paste an address or token into Clara. The first speech may take a moment
while the voice model loads.

Keep Blab running on the same computer as Clara Desktop. Clara sends text to
Blab on this computer, and Blab plays the audio through that computer's output
device.

## Turn on voice output

1. Open **Settings → Preferences → Voice output**. In a browser, PWA, or
   terminal, the card says voice output is not available on this device.
2. Choose the **Speech service** (today, Blab).
3. Turn on **Use voice output**. Clara checks that Blab answers; the switch
   stays off and shows an error with **Retry** if it does not.
4. Choose a **Voice** and move the **Speed** slider. These come from what Blab
   offers. If a saved voice or speed is no longer available, Clara uses the
   default voice or the nearest allowed speed and says so.
5. Press **Preview voice** to hear "Hi, I'm Clara, your voice assistant is now
   active." Press **Stop** to stop it.
6. Turn on **Always speak response** to read new assistant replies as they
   finish in the thread you are viewing.

The choice stays on this device and is never synced. Audio stays on this
computer and is never sent to the Clara hub or relay.

## Hear a reply

With voice output on and the check passed, an assistant reply with text shows a
speaker button in its hover bar, or under the message's **⋯** menu on a narrow layout.
Press it to hear the reply; press the stop button to stop. Starting another
reply stops the current one. Edited or regenerated replies are not spoken
automatically.

A reply that is folded opens when it starts speaking. Its words dim while
waiting, then return to normal one by one as they are spoken. If you fold it
again while it speaks, the speech continues; unfolding it shows where the
voice is. Code blocks are not read aloud: the voice says a short phrase in
their place, such as "TypeScript code here." or "Code block here." Inline code
is read and highlighted normally, and the preview voice in Settings does not
highlight anything.

Turning voice output off, or switching threads, stops the current speech.
**Always speak response** only reads newly finished replies in the open thread;
older replies, replies still being written, and replies in other threads do not
play.

## Current limits

- Voice output is available in Clara Desktop only.
- Blab is the only speech service for now.
- Code blocks are announced in words rather than read aloud.
- Speech starts after a reply finishes, not while it is still streaming.
- Audio is not streamed to a browser, and the hub does not manage the speech
  service.
- Blab plays on the computer's default output; you cannot choose another output
  device yet.
- Voice output settings do not sync between devices.

## Related

- [Settings](settings.md)
- [Chat and approvals](chat.md)
- [Desktop app](desktop.md)
