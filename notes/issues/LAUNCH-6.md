---
id: LAUNCH-6
type: launch
area: build
status: unclear
severity: low
opened: 2026-12-05
verified: 2026-12-05
evidence: "Android-only run of the full prebuild plugin chain (Expo default plugins included, in memory) on 2026-12-05 produced an app manifest with NO entry at all for READ_MEDIA_IMAGES, READ_MEDIA_VIDEO or READ_EXTERNAL_STORAGE — neither the plain permissions nor the tools:node=remove markers that android.blockedPermissions writes for them. plugins/withoutMediaPermissions.js filters every uses-permission with those names, which also deletes the remove markers. node_modules/expo-image-picker/android/src/main/AndroidManifest.xml:8 declares READ_EXTERNAL_STORAGE with no maxSdkVersion, so the manifest merger would add it back. The same run also listed SYSTEM_ALERT_WINDOW, WRITE_EXTERNAL_STORAGE and VIBRATE, which app.json does not request; whether they survive into a real build is unknown"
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

## Why `unclear`, not `open`

Nothing here has been seen in a built app. The container cannot run a Gradle build, so the
merged manifest — the only thing that matters — is unverified. It might be harmless:
`READ_EXTERNAL_STORAGE` grants nothing on Android 13+, and Play's photo-and-video
permissions policy is about `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO`, which no library
declares.

## How to settle it

Either of these shows the real permission list:

- Play Console → App bundle explorer → versionCode 9 → permissions (read-only, can be done
  now).
- After the next dev-client rebuild:
  `adb shell dumpsys package com.pedro.cardgameapp | grep permission`.

If `READ_EXTERNAL_STORAGE` (or the template extras) is there and unwanted, the likely fix
is to stop `withoutMediaPermissions.js` from deleting entries that carry
`tools:node="remove"`, so `blockedPermissions` does its job. That needs its own device
check, because the photo picker's "no permission prompt" behaviour depends on it.
