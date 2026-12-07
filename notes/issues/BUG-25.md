---
id: BUG-25
type: bug
area: poker
status: partial
severity: low
opened: 2026-12-07
verified: 2026-12-07
evidence: "Seen on the device 2026-12-07: a single-winner Poker showdown read 'Peter win!'. PokerGameScreen.js built both the status line (:1355) and the end-of-round modal title (:1524) as names.join(' & ') + ' win!', which only reads right for a split pot. Fixed in code 2026-12-07: both now call formatShowdownWinners (game/poker.js), which says 'wins' for one winner and 'win' for two or more. 3 new tests in __tests__/poker.util.test.js failed before the helper existed; 52 suites / 643 tests green after; Android bundle exports. Not yet seen on a device"
---

## Problem

At a Poker showdown with one winner, both the status line and the end-of-round pop-up
said "🏆 Peter win!". Fold wins were fine ("Peter wins!") because they use a different
string. Seen while playing Seven Card Stud on the device for [[BUG-24]]; the wording
predates that fix.

## Fix (2026-12-07, code only)

`formatShowdownWinners(winners)` in `game/poker.js` returns "Peter wins!" for one winner,
"Peter & Computer win!" for a split pot, and an empty string for an empty list.
`PokerGameScreen.js` uses it in both places, after the trophy emoji.

## Verified 2026-12-07

- Both showdown strings used " win!" for any number of winners: **true**, `git show
  HEAD:screens/PokerGameScreen.js` lines 1355 and 1524.
- The 3 tests in `__tests__/poker.util.test.js` (`formatShowdownWinners`) failed before
  the helper existed and pass now; full suite 52 suites / 643 tests: **true**.
- The Android bundle exports: **true**.
- Reads right on a device: **unclear**. The installed preview APK has the old code; this
  needs the next build. Hence `partial`.

## Device check

Win a Poker hand at showdown (not by everyone folding). The pop-up reads
"🏆 <name> wins!".
