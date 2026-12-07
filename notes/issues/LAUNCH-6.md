---
id: LAUNCH-6
type: launch
area: build
status: open
severity: low
opened: 2026-12-05
verified: 2026-12-07
evidence: "Confirmed on a real build 2026-12-07: adb dumpsys package on the installed versionCode 10 preview build (release) requests READ_EXTERNAL_STORAGE, WRITE_EXTERNAL_STORAGE and SYSTEM_ALERT_WINDOW, none of which app.json asks for. READ_MEDIA_IMAGES and READ_MEDIA_VIDEO are absent. Cause, from the 2026-12-05 plugin-chain run: plugins/withoutMediaPermissions.js deletes every uses-permission named READ_MEDIA_IMAGES, READ_MEDIA_VIDEO or READ_EXTERNAL_STORAGE, including the tools:node=remove markers android.blockedPermissions writes, so expo-image-picker's library manifest (AndroidManifest.xml:8, no maxSdkVersion) puts READ_EXTERNAL_STORAGE back. Where SYSTEM_ALERT_WINDOW and WRITE_EXTERNAL_STORAGE come from is not traced"
---

## Problem

Surfaced while verifying [[LAUNCH-5]] (2026-12-05). Filed separately, per the restructure
plan's rule that a survivor found during verification gets its own ID.

**`plugins/withoutMediaPermissions.js` undoes `android.blockedPermissions` for the three
media permissions.** Both target `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` and
`READ_EXTERNAL_STORAGE`. `blockedPermissions` writes a `tools:node="remove"` marker for
each. The plugin then deletes every `uses-permission` with those names, and the markers
go with them. That's fine for entries a plugin put in the app manifest. It is not fine for
entries in a *library* manifest, because those are merged in at build time and only a
remove marker can stop them.

`expo-image-picker`'s library manifest declares `READ_EXTERNAL_STORAGE` with no
`maxSdkVersion` (line 8). So the final app very likely requests it.

The same plugin-chain run also showed `SYSTEM_ALERT_WINDOW`, `WRITE_EXTERNAL_STORAGE` and
`VIBRATE`, which `app.json` never asks for. These probably come from Expo's Android
template. Whether a real EAS build keeps them could not be settled from the container.

## Device check 2026-12-07 (now `open`)

Run over Wireless debugging on the installed preview APK (versionCode 10, a release build
with the same plugins as production), with
`adb shell dumpsys package com.pedro.cardgameapp`.

- `READ_EXTERNAL_STORAGE` is requested: **true**. Not granted.
- `WRITE_EXTERNAL_STORAGE` is requested: **true**. Not granted.
- `SYSTEM_ALERT_WINDOW` ("display over other apps") is requested: **true**.
- `READ_MEDIA_IMAGES` and `READ_MEDIA_VIDEO` are requested: **false**, absent.
- `VIBRATE` is requested: **true**. Expected, since the app uses haptics.
- `CAMERA` is requested: **true**. Expected, since `app.json` asks for it for the profile
  photo.

So the guess below was right: the extras survive into a real build. Where
`SYSTEM_ALERT_WINDOW` and `WRITE_EXTERNAL_STORAGE` come from is still not traced.

None of these needs a Play Console declaration the way the foreground service in
[[LAUNCH-5]] did, so this does not block the versionCode 10 upload. It is still
permissions the app never uses.

## Why it was `unclear` until 2026-12-07

Nothing here had been seen in a built app. The container cannot run a Gradle build, so the
merged manifest — the only thing that matters — is unverified. It might be harmless:
`READ_EXTERNAL_STORAGE` grants nothing on Android 13+, and Play's photo-and-video
permissions policy is about `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO`, which no library
declares.

## Likely fix (not started)

Settled by the 2026-12-07 device check above. For `READ_EXTERNAL_STORAGE`, the likely fix
is to stop `withoutMediaPermissions.js` from deleting entries that carry
`tools:node="remove"`, so `blockedPermissions` does its job. That needs its own device
check, because the photo picker's "no permission prompt" behaviour depends on it.
