---
id: LAUNCH-5
type: launch
area: build
status: partial
severity: medium
opened: 2026-09-10
verified: 2026-12-07
evidence: "Fixed in code 2026-12-05. app.json android.blockedPermissions lists FOREGROUND_SERVICE, FOREGROUND_SERVICE_MEDIA_PLAYBACK and RECORD_AUDIO; plugins/withoutAudioServices.js adds tools:node=remove for expo-audio's AudioControlsService and AudioRecordingService (__tests__/withoutAudioServices.test.js). On 2026-12-07 adb dumpsys package on the installed versionCode 10 preview build (a release build) listed none of the three permissions and neither service. Pending: confirm on the device that sounds still play and mute works, then the versionCode 10 upload and the Play Console declaration clearing"
---

## Problem

**Google Play wants a foreground-service declaration Card Night should not need, and the permission comes from a library rather than from this app.**

The console lists the declaration as overdue against a 2024-01-31 deadline. Nothing in
`app.json` asks for it: the declared permissions are `NEARBY_WIFI_DEVICES`,
`ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `INTERNET`, `CAMERA` and
`MODIFY_AUDIO_SETTINGS`. The source is `expo-audio`, whose manifest is merged in:

```xml
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
<service android:name=".service.AudioControlsService" android:foregroundServiceType="mediaPlayback" />
<service android:name=".service.AudioRecordingService" android:foregroundServiceType="microphone" />
```

Card Night uses `expo-audio` for **short sound effects** — card flips, deals — through
`game/sounds.js`. It has no background playback, no media notification, no lock-screen
transport controls, and it already opts out of recording (`app.json` sets
`microphonePermission: false` and `recordAudioAndroid: false` on the plugin).

## Two ways to clear it, and they are not equivalent

**Complete the declaration.** Free, minutes, no code risk — but it tells Google the app
runs a media-playback foreground service, which it does not. Declaring a capability that
is not used is the same category of inaccuracy as the crash-data label this project just
corrected, pointed the other way.

**Remove the permission.** Honest, and there is precedent right here:
`plugins/withoutMediaPermissions.js` already strips `READ_MEDIA_IMAGES` and friends that
`expo-image-picker` injects, for exactly this reason — Play flags permissions the app does
not need, and `android.blockedPermissions` does not reliably remove a same-manifest entry.
The same plugin shape extends to these two permissions. *(Wrong — see the 2026-12-05
section below. That plugin cannot remove library-manifest entries.)*

Preferred: **remove**. It matches what the app actually does and it retires the
declaration rather than answering it.

## Risk, and why this is not done yet

Stripping the permissions is safe on its own. Stripping the two `<service>` entries may
not be — if `expo-audio` starts `AudioControlsService` when a sound plays, removing it
from the manifest turns a working sound effect into a runtime failure. Whether the
declaration clears with the permissions gone but the services present is also unverified.

So this needs a build and a device pass confirming sound effects still play, not a
config edit and an assumption. It is a small change with a real failure mode, which is
exactly the kind that deserves the device check rather than the shortcut.

## Not blocking iOS

Android-only. It blocks an Android production release whenever that happens; it has no
bearing on the App Store track.

## Also seen in the same review, filed here for now

The console shows a second warning: **"Your app uses deprecated APIs or parameters for
edge-to-edge."** `react-native-edge-to-edge` is in `expo.plugins`. No fix is proposed here
because none has been investigated — most likely it tracks an Expo/RN version bump rather
than anything in this repo. Recorded so it is not rediscovered from scratch.

## Verified 2026-12-05 — fixed in code, not yet built

Claims above, re-checked against today's code:

- `app.json` `android.permissions` lists no `FOREGROUND_SERVICE` permission — **true**
  (the six listed are as stated).
- `expo-audio`'s library manifest declares both foreground-service permissions and both
  services — **true**, and it also declares `RECORD_AUDIO`, which the original writeup
  missed. `expo-audio` is the only installed library declaring any of them.
- `game/sounds.js` only plays short effects — **true**: `createAudioPlayer`,
  `setAudioModeAsync`, then `seekTo(0)` + `play()` (`game/sounds.js:68-69`). No lock-screen
  or background API.
- "Already opts out of recording" via `microphonePermission: false` /
  `recordAudioAndroid: false` — **false for Android**; see below.
- `android.blockedPermissions` "does not reliably remove a same-manifest entry" (the
  precedent paragraph, quoting `plugins/withoutMediaPermissions.js`'s header) —
  **unclear**. Expo's `ensureBlockedPermission` removes any same-name entry and then adds
  the remove marker, so it should. The original failure on v4–v6 may have had another
  cause (the checklist blames a local `android/` folder that made EAS skip prebuild).
  Not settled here; see [[LAUNCH-6]] for a side effect that *is* settled.
- The Play Console claims (overdue, 2024-01-31 deadline, the edge-to-edge warning) —
  **not checkable from the repo**; they stand as recorded on 2026-09-10.


**The approach above would not have worked.** `plugins/withoutMediaPermissions.js` deletes
entries from the app's own manifest. `expo-audio`'s permissions and services live in the
*library* manifest, which Gradle's manifest merger adds afterwards, so deleted lines come
straight back. The only thing that removes a library entry is a `tools:node="remove"`
marker in the app manifest, which the merger applies after merging. Expo writes exactly
that marker for every name in `android.blockedPermissions` (`ensureBlockedPermission` in
`@expo/config-plugins/build/android/Permissions.js`).

**What changed:**

- `app.json` → `android.blockedPermissions` gains `FOREGROUND_SERVICE`,
  `FOREGROUND_SERVICE_MEDIA_PLAYBACK` and `RECORD_AUDIO`.
- New `plugins/withoutAudioServices.js`, registered in `app.json` `plugins`, adds
  `tools:node="remove"` for `expo.modules.audio.service.AudioControlsService` and
  `expo.modules.audio.service.AudioRecordingService`. Covered by
  `__tests__/withoutAudioServices.test.js`.

**Why removing the services is safe, as of `expo-audio` 1.1.1:**
`AudioControlsService` only starts from `AudioPlayer.setActiveForLockScreen(true)`
(`AudioPlayer.kt:103-106`), the lock-screen media-controls API. `game/sounds.js` never calls
it; it uses only `createAudioPlayer`, `setAudioModeAsync`, `seekTo` and `play`.
`AudioRecordingService` only starts from `AudioRecorder`, and the app never records.
`AudioControlsService.clearSession()` does run, but is a no-op when the service never
started (`AudioControlsService.kt:381-382`). The plugin's header says to re-check all of
this on any `expo-audio` upgrade.

**`RECORD_AUDIO` was coming from two places, and both are now covered.** The original
writeup said the app "already opts out of recording" via `recordAudioAndroid: false`. That
only stops `expo-audio`'s *plugin* adding the permission. Its library manifest still
declares it. Separately, `expo-image-picker`'s plugin adds `RECORD_AUDIO` to the app
manifest by default, because `microphonePermission` is not set to `false` in `app.json`.
The microphone is never used, and the privacy notes say so. The new `blockedPermissions`
entry removes both copies.

**Checked in the container:** a run of the full Android prebuild plugin chain (Expo's
default plugins included, in memory, no files written) produced an app manifest with
`tools:node="remove"` on all three permissions and both services, plus the `tools`
namespace. `npm test`: 51 suites / 599 tests green.

**Still to check, so this stays `partial`:**

1. After the dev-client rebuild:
   `adb shell dumpsys package com.pedro.cardgameapp | grep -E "FOREGROUND_SERVICE|RECORD_AUDIO"`
   prints nothing. That is the merged result, which the container cannot produce,
   because local Android builds do not work here.
2. On the device, the deal and win sounds still play and mute still works. A crash on
   the first sound would mean the service is needed after all. In that case, revert the
   plugin.
3. After the versionCode 10 upload: Play Console → App bundle explorer lists neither
   permission, and the overdue declaration clears. Whether it clears while versionCode 9
   (closed) and 8 (internal) are still active is unknown.

## Device check 2026-12-07

Run over Wireless debugging on the installed preview APK (versionCode 10, versionName
1.1.0). The preview profile makes a release build with the same plugins as production.

- Item 1: `adb shell dumpsys package com.pedro.cardgameapp` lists none of
  `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` or `RECORD_AUDIO`, and no
  `AudioControlsService` or `AudioRecordingService`: **true**.
- Item 2, sounds still play and mute works: **unclear**, needs Pedro's ears.
- Item 3, the Play Console declaration clears: **unclear**, waits for the upload.

The same dump showed other permissions this issue does not cover; see [[LAUNCH-6]].
