---
verified: 2026-12-05
---

# Build & release status

### Current state (2026-12-05)

The newest store build is **versionCode 9 (1.1.0)**. It was released to the closed track on
2026-07-26. versionCode 8 (1.0.0) is on Internal testing. The repo never recorded the
versionCode 9 build; the Play Console showed it on 2026-09-10. `app.json` is on
**versionCode 10** (bumped 2026-12-05) for the next upload.

The versionCode 9 build predates the 2026-08-02 Firebase security fixes and everything
since, including the 2026-09-08 poker variants, Back-button fixes and Blackjack's Double
Down. See [[LAUNCH-3]] for the full history.

Done since 2026-08-15:
- Firebase rules republished 2026-08-18 and confirmed by the 2-device (emulator) retest
  on 2026-09-09.
- Privacy-policy crash-reporting section added 2026-08-18 (`4f47d36`).
- `expo.extra.sentryDsn` set and the Sentry Expo config plugin added 2026-09-09 (`bab0eac`,
  [[LAUNCH-4]]). It is native config, so it does nothing until the next dev-client rebuild.

Left before the next production build (same order as [[LAUNCH-3]]):
1. Fix [[LAUNCH-5]] (foreground-service permission merged in by `expo-audio`). Done in
   code 2026-12-05; device check pending.
2. Bump `android.versionCode` to 10. Done 2026-12-05.
3. One dev-client rebuild. On device, check that sound effects still play and that a test
   error reaches Sentry.
4. Play Console Data Safety form, including crash data. Saved 2026-12-05; not yet sent
   for review.
5. Run `eas build --profile production --platform android`, then submit to Play Console.

### Build workflow (for native deps/config changes)

```
eas build --profile development --platform android
```

...then install the new APK and `npx expo start --dev-client`. Native changes (new
modules, `app.json` manifest/config) only take effect after a build — EAS is the only
path (local `expo run:android` doesn't work on this machine). Pure-JS changes hot-reload
over Metro with no rebuild.

### What shipped in the 2026-06-04 development build (historical)

All confirmed live on device at the time:
- **Immersive bars** — `react-native-edge-to-edge` + `<SystemBars hidden>` in `App.js`.
- **`expo-screen-orientation`** native module — drives the runtime orientation lock.
- **`react-native-gesture-handler`** — powers Solitaire drag-and-drop.
- **Smaller APK** — dead JEWEL theme + unused source icon removed.
- **Local-network permissions** confirmed present for multiplayer.

`app.json` remains `"orientation": "default"`; the runtime lock decides.
