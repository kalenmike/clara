---
title: Notifications
description: Attention alerts, sounds, desktop notifications, Web Push, and plan limit reminders.
sidebar_position: 9
---

# Notifications

Clara can tell you when a thread needs attention, even when the window is in the
background or closed. Alerts are optional and can be tuned per device.

## The four Attention states

| State                | Meaning                                        |
| -------------------- | ---------------------------------------------- |
| **Needs Input**      | A run is waiting on an approval or a question. |
| **Error**            | The latest reply failed.                       |
| **Ready for Review** | A finished, error-free Plan reply is waiting.  |
| **Thread Complete**  | Any other finished agent reply.                |

A thread that is open and focused never alerts. Delegated sub-agent threads
do not alert; their parent thread reports the result. Archived and snoozed
threads, threads whose latest message is from you, and interrupted runs do not
alert.

## Sounds

Open **Settings → Notifications**.

- **Attention notification sounds** covers the four states.
- **UI sounds** covers the Archive and Build chimes.
- The volume slider applies to both.
- Each state can be muted without silencing the others.

With Simplify settings on, one switch applies to all four states; turning it on
also restores the volume to 70%.

## Desktop notifications

Desktop notifications are offered on devices with a mouse or trackpad. In a
browser, turn the switch on and allow the browser permission. Clara Desktop uses
the operating system's notifications and does not ask. **Send test** confirms
that the operating system actually shows the alert, and plays the ready-for-review
sound when Attention sounds and that state are on.

Alerts for **Error** and **Needs Input** ask the operating system to stay visible
until you dismiss or click them. **Ready for Review** and **Thread Complete**
alerts dismiss normally. Your notification settings, Focus mode, or Do Not
Disturb can still override how long they stay.

Without permission, sounds and the sidebar still work.

## Push notifications

Push notifications work in a browser or installed PWA while Clara is connected
through the hub. They arrive after the last browser window is closed. Clara
Desktop does not include Web Push, because it has no service worker; its native
notifications work while the window is running.

- On iPhone and iPad, add Clara to the Home Screen and open it from that icon
  before turning push on.
- **Send test** proves delivery.
- Tapping a notification focuses Clara, opens the thread, and clears its unread
  mark.

While a desktop Clara window or the Clara Desktop app is visible and recently
used, mobile pushes are held so the desk is alerted once. The idle window is
**Hold phone alerts** in Settings and defaults to five minutes. Hiding or
minimizing the window, locking the screen, or closing the tab releases the phone.

## Plan limit reminders

When a plan limit is reached and reports a reset time, open the limit's details
in the right panel's **Usage** accordion and choose **Notify me when it resets**.
The hub keeps the reminder, so you do not need to enable browser notifications
on the device where you set it; Clara uses the notification settings and push
subscriptions you already have.

One reminder is kept for that limit across every Clara session connected to the
same harness. While it is set, the limit's details show **Reminder pending**
with **Cancel** instead of the button. The hub checks the limit when it resets
and notifies you once the limit is usable again, named after the limit and
saying it is available again. It keeps checking while the adapter is offline or
the limit is still reached, and drops the reminder if the plan or limit no
longer exists.

When the limit resets, subscribed phones and browsers receive a push. A
connected Clara Desktop, or a browser with desktop notifications on but no push
subscription, shows a system notification instead, always respecting your
notification switches. While a desktop is visible and able to alert, mobile
pushes are held so the desktop tells you once. If no device has push
notifications on and no desktop client is connected, the hub waits up to 24
hours after the reset time for one to come back, then drops the reminder.

The reminder notification opens Clara instead of a thread. Supporting browsers
replace an earlier copy of the same reminder instead of showing duplicates, and
a browser with push on does not also show the desktop copy.

## Alerts from orchestration

When orchestration is reachable, a failed, stalled, or budget-killed run, or a
finished result, is delivered into the Clara thread that started it. The
thread moves to Needs Input or Ready for Review. A client that uses the
engine surface holds worker-session alerts; other clients receive them
normally.

## In-app toasts

Clara also shows theme-matched toasts with distinct icons for success, warning,
info, and error. The surface and accent come from the active palette, so the
colors follow your theme. A thin line along the bottom moves from left to right
for the toast's dismiss time, pausing while you hover the stack, hold the toast,
or hide the tab. Click or tap anywhere on a toast to dismiss it. Swipe away
works too. On phones the toasts appear just below the top bar, so the menu and
title stay reachable.

## If alerts do not arrive

- Check the browser permission for the Clara site, or the operating system's
  notification settings for Clara Desktop.
- On iPhone, confirm Clara was added to the Home Screen and opened from there.
- Send a test notification from Settings; turn Attention sounds on if you expect the
  test to play its sound.
- If push is on but the phone stays quiet, check whether a desktop Clara window
  is holding mobile pushes.
- Clear cached app data and subscribe again if the push subscription was
  dropped.

See [Troubleshooting](troubleshooting.md).

## Related

- [Settings](settings.md)
- [Understand the screen](concepts.md)
