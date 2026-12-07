---
verified: 2026-12-05
---

# Post-Launch Checklist

Status as of first submission: **v8 (versionCode 8) submitted to Closed testing
(Alpha) — "In review"** on 2026-07-01. Google reviews first submissions in ~1–3
days (sometimes hours, sometimes up to a week).

---

## When the review is APPROVED — verify on the real release build
Release builds can behave differently from the dev client, so check these on an
actual installed-from-Play build:

- [ ] Neon app icon shows on the home screen (+ splash screen)
- [ ] Picking a profile photo opens the system photo picker with **no permission
      prompt** (the READ_MEDIA_IMAGES fix)
- [ ] An **online** game connects and syncs (Firebase works outside dev) — host
      on one phone, join with the room code on another
- [ ] A **local Wi-Fi** game still works
- [ ] Content is correct: no Wild Round anywhere; About shows "Created by
      TwistedMetl"; games list is the 8 games
- [ ] Play a full round of each game once to confirm nothing regressed in release

## If the review is REJECTED
- Read Google's reason carefully; it's usually one specific policy item.
- Common first-timer rejections: data-safety mismatch, content-rating mismatch,
  or a permission not declared. Bring the exact wording back and we'll fix it.

---

## Known open items (do BEFORE a public production launch)
- [ ] **Firebase security rules — republished 2026-08-18, not yet functionally
      confirmed.** The 2026-07-04 rules were superseded by two security fixes on
      2026-08-02 (`ab6e47e`, `9c1c09b`), and Pedro reports republishing
      `database.rules.json` in the Firebase console on 2026-08-18. The console is
      the only witness to that publish — nothing in this repo can confirm what the
      live rules say, so the deploy stays unconfirmed until the 2-device retest
      below passes. Tracked as [[LAUNCH-3]], the current source of truth for this
      item. Do not check this box until that retest is done. Hardened rules at
      `database.rules.json` (stores `rooms/*` plus per-player `privateNet/*`;
      coins/profile/achievements are local, never in Firebase).
      **Still to confirm:** re-test online MP end-to-end (host + join + play) so a
      rule mistake would surface as a failed join/move. Original deploy steps kept
      below for reference:
        1. Firebase console → your project → Realtime Database → **Rules** tab.
        2. Replace the wide-open test rules with the contents of
           `database.rules.json`, then **Publish**. (Or, with the Firebase CLI:
           `firebase deploy --only database` — `firebase.json` points at the file.)
        3. Re-test online multiplayer end-to-end afterward (host + join + play):
           the rules restrict writes, so a mistake would surface as failed
           joins/moves. See the checklist below.
      NOTE: `database.rules.json` is kept **comment-free on purpose** — the console
      Rules editor errors ("Line 2: Expected 'rules' property") if the top level is
      anything but a single `rules` key. Do NOT re-add `"//"` comment keys.
      Also confirm **Anonymous** sign-in is enabled (Authentication → Sign-in
      method) — the rules require `auth != null`, so nothing works without it.
      Full rule-by-rule explanation lives in [[Database Rules]].
- [ ] **Each upload needs a higher versionCode** — next build is **10**. versionCode 9
      was released to the closed track on 2026-07-26 (Play Console, recorded
      2026-09-10). `app.json` was bumped to 10 on 2026-12-05. Bump `app.json` →
      android.versionCode again before every later `eas build`.
- [ ] **Clear the foreground-service declaration** that Play shows as overdue. The
      permission comes from `expo-audio`, not this app. **Removed in code 2026-12-05**
      (`android.blockedPermissions` plus `plugins/withoutAudioServices.js`), along with
      the unused `RECORD_AUDIO`. Still to do: rebuild, check on a device that sound
      effects still play, then confirm Play clears the declaration after the
      versionCode 10 upload. See [[LAUNCH-5]].

## Future work (whenever you're ready)
- [ ] **iOS / App Store** — see [[iOS Setup]] (Apple Developer account + iOS
      Firebase `GoogleService-Info.plist`, then Claude wires the repo side).
      Payoff: iPhone friends can play online with Android friends (cross-platform).
- [ ] **Game expansion** — see [[Roadmap]] (top pick: Hearts, fills the
      trick-taking gap; plus dice + party games).
- [ ] **Freemium unlock** — gate online multiplayer behind a one-time in-app
      purchase. Requires a merchant account + `react-native-iap` + a rebuild.
      When this ships, update the Play "Digital purchases" data-safety answer to
      Yes.
- [ ] **Online variant selection** for Poker/Rummy (currently defaults to Texas
      Hold'em / Gin Rummy in online mode).
- [ ] **Poker AI is too weak** — folds far too often, making single-player Poker
      trivial and unsatisfying (noticed 2026-07-01). Improve the AI's betting
      logic (call/raise more with reasonable hands). Also why the "win an all-in"
      achievement was cut — outcomes vs this AI are too easy to game.

## Build recipe (reminder)
```
git pull origin main
# delete stale native folders so EAS prebuilds fresh from app.json:
Remove-Item -Recurse -Force android, ios -ErrorAction SilentlyContinue
eas build --profile production --platform android
```
(The `android/` folder must not exist locally, or EAS skips prebuild and ignores
app.json changes — that caused the versionCode/permission issues on v4–v6.)

## Security audit remediation (2026-08-02) — BLOCKING

From the structural audit on branch `fix/audit-remediation`. The first item is
the one that matters most: two critical fixes are code-complete but **inert**
until the rules are re-published.

- [x] **Re-publish `database.rules.json`** in the Firebase console (Realtime
      Database → Rules → paste → Publish). Reported done 2026-08-18 by Pedro.
      Before that, per-player hands were readable by every player in the room and
      a client could forge `sender` to act as another player. The committed file
      was checked the same day and is paste-clean (single top-level `rules` key,
      no comment keys), so the console had no reason to reject it — but the publish
      itself is unverifiable from the repo. Treat the fixes as live only once the
      2-device retest below passes. Keep the file comment-free — the console
      rejects any top-level key but `rules`.
- [x] **Re-test online multiplayer end-to-end on 2 devices.** Done 2026-09-09.
      A hosted online poker room was joined by a second client and a full
      Texas Hold'em hand played to showdown. Host held A♣ J♠ and the client
      5♠ 6♦; **each client saw only its own hole cards**, the opponent's seat
      showed no cards at all until showdown, and both devices agreed on every
      shared value (pot, stacks, board, turn order). At showdown both hands
      revealed and scored correctly against a two-Queen board — client Two Pair
      (queens and sixes) beat host One Pair — and the 40 pot paid to the right
      player. That is the confirmation this item existed for: the 2026-08-18
      rules republish took, and `privateNet/*` is scoped correctly.
      **Caveat worth knowing:** the two clients were Android emulators on one
      machine, not two physical handsets. What matters for the rules check is
      that they are separate installs with separate app data authenticating
      independently, which they are — but if you want a physical-device
      confirmation before shipping, this does not replace it.
- [x] **Set `expo.extra.sentryDsn` and add the Sentry Expo config plugin.** Done
      2026-09-09. `app.json` now carries the DSN and lists
      `@sentry/react-native/expo` in `expo.plugins`; see [[LAUNCH-4]] for why the
      DSN alone was not enough. Verified with `npx expo config --type prebuild`,
      which resolves the whole plugin chain and exits 0 — it warns only that
      organization/project are absent, which is by design: those and the auth
      token belong in `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN`
      environment variables, never in the committed config. All three were set
      on EAS (preview + production environments) on 2026-12-06, after the first
      release build failed without them; see [[LAUNCH-4]]. Checked separately:
      the "could not connect to Sentry native SDK" dialog on dev builds is
      `__DEV__`-guarded in the SDK and cannot reach players.
      **Still to do before this is trustworthy:** rebuild the dev client (native
      module), then throw a deliberate test error and confirm it arrives in the
      Sentry console with a readable stack trace. A DSN that resolves is not the
      same as reporting that works.
- [ ] **Declare Diagnostics → Crash Data in the Play Console Data Safety form.**
      BLOCKING, and new as of 2026-09-09 because setting the DSN is what created
      it. The store listing currently declares no crash-data collection, which
      was true for versionCode 8 and is false for any build made from this commit
      onward. Shipping crash reporting without the declaration is a labels-do-not-
      match-behaviour rejection on submission and a takedown trigger after
      approval. `docs/privacy.html` and `notes/ops/App Store Review Notes.md`
      were both updated in the same change; the console form is the one part
      that cannot be done from the repo.
      **Saved 2026-12-05, not yet sent for review.** All seven data types and
      the other answers were checked against the code; the final answers are in
      `notes/ops/App Store Review Notes.md` → "Google Play → Data safety form".
      Tick this once it is sent for review.
- [x] **Add a privacy-policy line covering crash data leaving the device.**
      Done 2026-08-18 in `4f47d36`. `docs/privacy.html` now has a "Crash
      reporting" section stating that Sentry is bundled but switched off and
      sends nothing today, and naming what it would send if a DSN is ever set
      (error, screen, app version, device model — never name, photo, or
      gameplay data). The same commit corrected a much larger problem in that
      file: it had claimed the app transmits nothing off-device at all, which
      was false for Firebase online multiplayer *and* for custom profile
      photos (`game/avatarTransmit.js` downscales and base64-encodes them for
      transmission). See `notes/ops/App Store Review Notes.md` for the
      verified data-flow breakdown and the store privacy-label answers.
      **Paired with the item above:** if `expo.extra.sentryDsn` is ever set,
      the policy's crash-reporting section and the Diagnostics → Crash Data
      label must both be updated in that same change.
- [ ] Device-verify the Card memoization actually improves the Solitaire deal —
      the tests prove the listener count dropped, not the frame timing.

### Known residue (not fixable client-side)
Rooms abandoned by a host who never reopens the app are never collected. Each
host now sweeps its OWN leftover room on next launch, but a global TTL needs a
Cloud Function: listing rooms client-side would require a read grant on the
`rooms` node, which would let anyone enumerate every live room code.
