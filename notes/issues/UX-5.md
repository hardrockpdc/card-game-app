---
id: UX-5
type: ux
area: poker
status: open
severity: low
opened: 2026-12-06
verified: 2026-12-07
evidence: "screens/PokerGameScreen.js:1459-1510: on the player's turn the screen adds two rows, Fold + Check/Call (actionRow) and up to four raise presets (+minRaise, +2x minRaise, Pot, All-In; raiseOptions at :1146) in a wrapping raiseRow. Off-turn the same area is only a 'Waiting…' line, so the layout grows when the turn starts. Parked 2026-12-06 until after the launch device checks and the versionCode 10 upload. Not started"
---

## Problem

Pedro wants as much of the screen as possible for the cards. On the player's turn Poker
adds two rows of buttons under the hand:

- Fold and Check/Call.
- Up to four raise presets: +20, +40, Pot and All-In.

When it is not the player's turn the area is only a "Waiting…" line, so the table
probably shifts when the turn starts. That has not been seen on a device yet; it is read
from the layout code.

## Idea considered and turned down

A pop-up on the player's turn holding the cards, the total and the actions. Turned down
because the decision depends on what the pop-up would cover: the pot, the board, other
players' bets and, in Stud, their up cards. Blackjack was looked at for the same idea and
left alone: its Hit/Stand bar already shows only while the player is acting
(`screens/GameScreen.js:908`).

## Agreed direction (parked)

1. One row by default: **Fold | Check/Call | Raise**.
2. Tapping **Raise** opens a small tray just above that row with the four amounts. Only
   the crowded part pops up; the table stays visible.
3. Keep the row's height reserved off-turn, so the table does not jump.

Only `screens/PokerGameScreen.js` changes; no betting logic does. Follow §2.4 if the tray
animates (snap open with reduced motion on).

## Testing plan (parked 2026-12-07)

Check the new bar on the phone with **Maestro** (mobile UI testing, YAML flows) instead of
screenshots and taps by hand.

- **Why Maestro:** a flow finds elements by text or accessibility label, not by screen
  position, so it survives layout changes. The Poker screen already has the labels it
  needs: cards (`PokerGameScreen.js:1420`, "rank of suit"), Fold (`:1466`), Check/Call
  (`:1475`) and each raise preset (`:1501`, "Raise …").
- **Where the flows live:** a `.maestro/` folder in the repo, so one command reruns every
  check after a change. Useful flows: the bar is one row off-turn and on-turn, Raise opens
  the tray, the table does not move when the turn starts, and the Stud header reads
  "Ante 5 · Bring-in 10" ([[BUG-24]]).
- **Not an app dependency:** Maestro runs on the server and talks to the phone. It adds
  nothing to the app (§2.6 does not apply) and needs no rebuild.
- **Needs first:** adb in the container, Wireless debugging on the phone, a permission rule
  Pedro approves for adb (earlier automatic attempts to fetch and run adb were refused by
  the permission check, which is correct), and Java 17 or newer.
- **Turned down:** Detox (native build changes), Appium (too heavy for one developer) and
  React Native Testing Library (runs in Jest, so it can't show layout or screen space,
  which is the point of this issue).

Not tried on this server yet; there is no setup time estimate.

## When

After the device checks for LAUNCH-5, LAUNCH-6, BUG-23, BUG-24 and the Sentry test, and
after the versionCode 10 upload.
