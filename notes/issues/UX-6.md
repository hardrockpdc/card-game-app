---
id: UX-6
type: ux
area: ui
status: partial
severity: low
opened: 2026-12-07
verified: 2026-12-07
evidence: "Seen on the device 2026-12-07: after 'Later', the daily bonus pop-up came back every time Home regained focus, because HomeScreen.js's useFocusEffect opened it whenever getDailyStatus said canClaim. The pop-up was also the only way to claim. Fixed in code 2026-12-07: game/dailyBonus.js takeDailyBonusAutoShow lets it open by itself at most once per local day (key @cardnight:daily:prompted_on); Home shows a gift button next to the coin pill while today's bonus is unclaimed, which reopens it. 4 new tests in __tests__/dailyBonus.test.js failed before the function existed; 52 suites / 643 tests green after; Android bundle exports. Not yet seen on a device"
---

## Problem

The daily bonus pop-up opened by itself every time the Home screen came into view while
today's bonus was unclaimed. "Later" closed it, but going into any game and back brought it
straight back. Seen while testing [[BUG-24]] on the device.

The obvious fix, "Later hides it for the day", had a catch: the pop-up was the only way to
claim. Hiding it for the day would have cost the player that day's coins and reset the
streak.

## Fix (2026-12-07, code only), chosen by Pedro

1. The pop-up opens by itself **once a day**, the first time Home shows while the bonus is
   unclaimed. `takeDailyBonusAutoShow()` in `game/dailyBonus.js` answers yes at most once
   per local day and stores the day in `@cardnight:daily:prompted_on`.
2. While today's bonus is unclaimed, Home shows a **🎁 button** next to the coin pill
   (`accessibilityLabel` "Claim daily bonus"). Tapping it reopens the pop-up.
3. Claiming hides the 🎁 straight away.

Turned down: showing it once per app launch (claiming after "Later" would need an app
restart nobody would guess), and "Later means skip today" (loses the coins and the
streak).

If storage fails, the pop-up doesn't open by itself, but the 🎁 still works.

## Verified 2026-12-07

- Before the fix, Home opened the pop-up on every focus while claimable, and nothing else
  opened it: **true**, `git show HEAD:screens/HomeScreen.js` (the `getDailyStatus` call
  inside `useFocusEffect`, and `setShowDailyBonus(true)` appears only there).
- The 4 tests in `__tests__/dailyBonus.test.js` (`takeDailyBonusAutoShow`) failed before
  the function existed and pass now; full suite 52 suites / 643 tests: **true**.
- `HomeScreen`'s new `useState` sits with the others above its only `return`: **true**.
- The Android bundle exports and contains "Claim daily bonus": **true**.
- Works on a device: **unclear**. Needs the next build. Hence `partial`.

## Device check

1. Open the app with today's bonus unclaimed. The pop-up opens by itself.
2. Tap "Later". A 🎁 shows next to the coins.
3. Open a game and come back to Home. The pop-up does **not** open again.
4. Tap the 🎁. The pop-up opens; claim. The coins go up and the 🎁 disappears.
5. Next day: the pop-up opens by itself once again.
