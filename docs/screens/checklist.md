# Screens checklist

One line per mockup artboard. The owner ticked each desktop line after comparing the screenshot with the mockup.
Desktop screens come from `node desktop/scripts/screens.ts` (build the desktop first) with fake data.
Mobile and native screens need a device or simulator build; the last section names what to check there.

- [x] Pip: six moods with the big Pip and the notes on motion, matches PipSheet: desktop-pip-moods.png
- [x] Desktop: notes pinned on screen with Pip and +N, matches Main: desktop-on-screen.png
- [x] Desktop: step note, SVG and canvas visuals, the expanded HTML visual, matches StepVisual: desktop-step-visual.png
- [x] Desktop: note lifecycle (Undo 5 s, Answered elsewhere, Closed by the hub), matches States: desktop-lifecycle.png
- [x] Desktop: Sent, flying into Pip, matches States: desktop-sent.png
- [x] Desktop: offline, answers queued, matches States (Hub out of reach): desktop-offline.png
- [x] Desktop: key legend while the overlay has focus, matches Focus (Keys): desktop-shortcuts.png
- [x] Desktop: presenting, urgent only as a thin bar at the top, matches Focus (While you present): desktop-presenting.png
- [x] Desktop: tray, Notes, matches Tray: desktop-tray-notes.png
- [x] Desktop: tray, Done, matches Tray: desktop-tray-done.png
- [x] Desktop: tray, Chats, matches Tray: desktop-chats.png
- [x] Desktop: chat thread (mention, file, question with buttons), matches GroupChat: desktop-chat-thread.png
- [x] Desktop: visual expanded (Pin, Open in browser), matches StepVisual: desktop-visual.png
- [x] Desktop: first run, pair this device, matches Setup: desktop-pairing.png
- [x] Desktop: first run in Settings, pair this device, matches Setup: desktop-setup.png
- [x] Desktop: Settings, Setup, matches Setup: desktop-settings-setup.png
- [x] Desktop: Settings, Sources, matches Settings: desktop-settings-sources.png
- [x] Desktop: Settings, On screen, matches SettingsOnScreen: desktop-settings-on-screen.png
- [x] Desktop: Settings, Quiet hours, matches SettingsQuiet: desktop-settings-quiet-hours.png
- [x] Desktop: Settings, Devices (pair a phone by QR), matches SettingsDevices: desktop-settings-devices.png

## Checked on the device build (step 13)

These cannot be captured on this machine; the owner approved them to be checked on the device build.

- Mobile: pair by scanning the QR (pair, scan, setup)
- Mobile: Notes tab
- Mobile: Chats tab and chat thread
- Mobile: Done tab
- Mobile: visual full screen
- Mobile: Settings (Sources, On screen, Quiet hours, Devices)
- iOS: Live Activity on the lock screen and Dynamic Island
- iOS: home screen widget
- Android: Pip bubble over other apps
- Android: home screen widget
