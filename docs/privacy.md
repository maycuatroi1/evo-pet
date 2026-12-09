# evo-pet privacy policy

Effective 9 December 2026. Applies to the evo-pet apps for iOS, Android, macOS, Windows and Linux.

## Summary

evo-pet does not collect your data. The apps talk only to the relay you pair them with, which you or your
organisation host. The developer of evo-pet runs no server that receives your notes, answers, chats or device
information, and the apps contain no analytics, advertising or tracking code.

## What the app handles

- **Notes, answers and chat messages.** The app downloads notes from your relay, shows them, and sends your
  answers, Snooze, Done and chat messages back to that relay. The relay forwards answers to the service that asked,
  as you configured it.
- **Device pairing.** When you pair, the app sends the relay a device name and platform (for example "iPhone, iOS")
  and stores the device token the relay returns in the system keychain or keystore.
- **Push notification token.** If you allow notifications, the app sends your relay the push token Apple (APNs) or
  Google (Firebase Cloud Messaging) gives your device, so the relay can notify you and update Live Activities.
  Apple and Google deliver those notifications under their own privacy policies.
- **Local storage.** Settings and the last copy of your notes stay on the device so the app works offline. Deleting
  the app deletes them.

## Permissions

- **Camera**: only to read the pairing QR code on the Devices page. No image is stored or sent.
- **Microphone and speech recognition**: only while you dictate a reply. The operating system's speech service turns
  speech into text (Apple's on iOS, Google's on Android); evo-pet sends the text you confirm to your relay and keeps
  no audio.
- **Photo library (iOS)**: only when a visual in a note asks for an image and you pick one. Evo Pet does not read your
  library on its own.
- **Notifications, display over other apps (Android bubble)**: to show notes while the app is closed.

## Sharing

evo-pet shares nothing with the developer or with third parties. What reaches your relay is governed by whoever runs
that relay.

## Children

evo-pet is a work tool and is not directed at children under 13.

## Deleting your data

Unpair the device on the Devices page or delete the app to remove what is stored on the device. Notes and devices
held by a relay are deleted by its operator.

## Changes and contact

Changes to this policy are published in this file, in the
[evo-pet repository](https://github.com/maycuatroi1/evo-pet/blob/main/docs/privacy.md), with a new effective date.
Questions: open an issue at https://github.com/maycuatroi1/evo-pet/issues.
