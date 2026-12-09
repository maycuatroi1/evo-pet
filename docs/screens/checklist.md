# Screens checklist

One line per mockup artboard. The owner ticks a line after comparing the screenshot with the mockup.
Desktop screens come from `node desktop/scripts/screens.ts` (build the desktop first) with fake data.
Mobile and native screens need a device or simulator build; those lines name what to capture there.

- [ ] Pip: six moods with the big Pip and the notes on motion, matches PipSheet: desktop-pip-moods.png
- [ ] Desktop: notes pinned on screen with Pip and +N, matches Main: desktop-on-screen.png
- [ ] Desktop: step note, SVG and canvas visuals, the expanded HTML visual, matches StepVisual: desktop-step-visual.png
- [ ] Desktop: note lifecycle (Undo 5 s, Answered elsewhere, Closed by the hub), matches States: desktop-lifecycle.png
- [ ] Desktop: Sent, flying into Pip, matches States: desktop-sent.png
- [ ] Desktop: offline, answers queued, matches States (Hub out of reach): desktop-offline.png
- [ ] Desktop: key legend while the overlay has focus, matches Focus (Keys): desktop-shortcuts.png
- [ ] Desktop: presenting, urgent only as a thin bar at the top, matches Focus (While you present): desktop-presenting.png
- [ ] Desktop: tray, Notes, matches Tray: desktop-tray-notes.png
- [ ] Desktop: tray, Done, matches Tray: desktop-tray-done.png
- [ ] Desktop: tray, Chats, matches Tray: desktop-chats.png
- [ ] Desktop: chat thread (mention, file, question with buttons), matches GroupChat: desktop-chat-thread.png
- [ ] Desktop: visual expanded (Pin, Open in browser), matches StepVisual: desktop-visual.png
- [ ] Desktop: first run, pair this device, matches Setup: desktop-pairing.png
- [ ] Desktop: first run in Settings, pair this device, matches Setup: desktop-setup.png
- [ ] Desktop: Settings, Setup, matches Setup: desktop-settings-setup.png
- [ ] Desktop: Settings, Sources, matches Settings: desktop-settings-sources.png
- [ ] Desktop: Settings, On screen, matches SettingsOnScreen: desktop-settings-on-screen.png
- [ ] Desktop: Settings, Quiet hours, matches SettingsQuiet: desktop-settings-quiet-hours.png
- [ ] Desktop: Settings, Devices (pair a phone by QR), matches SettingsDevices: desktop-settings-devices.png
- [ ] Mobile: pair by scanning the QR (pair, scan, setup): not captured, needs a device build
- [ ] Mobile: Notes tab: not captured, needs a device build
- [ ] Mobile: Chats tab and chat thread: not captured, needs a device build
- [ ] Mobile: Done tab: not captured, needs a device build
- [ ] Mobile: visual full screen: not captured, needs a device build
- [ ] Mobile: Settings (Sources, On screen, Quiet hours, Devices): not captured, needs a device build
- [ ] iOS: Live Activity on the lock screen and Dynamic Island: not captured, needs an iOS build
- [ ] iOS: home screen widget: not captured, needs an iOS build
- [ ] Android: Pip bubble over other apps: not captured, needs an Android build
- [ ] Android: home screen widget: not captured, needs an Android build
