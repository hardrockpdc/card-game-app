---
id: BUG-26
type: bug
area: conquian
status: partial
severity: medium
opened: 2026-12-08
verified: 2026-12-08
evidence: "Seen on the device 2026-12-08 (Pedro's screenshots, four players): the Active card drew over Computer 3's bar and was cut off at the bottom by the Your Melds panel; in one screenshot Computer 3's own bar was cut off too. Cause: ConquianGameScreen.js gave the Active card the height left under the three stacked opponent bars (activeArea had flex: 1 and centred its content). Once opponents had melds, that height was about zero, so the centred card overflowed up over the bars and down under the meld panel, which is drawn after it. Fixed in code 2026-12-08: the bars sit in a ScrollView on the left and the Active card has its own column on the right (centerRow, oppScroll, activeArea without flex); the error line moved below both. Android bundle exports. Not yet seen on a device"
---

## Problem

In a four-player Conquián game the Active card (the face-up card on offer) drew on top
of Computer 3's bar, and its bottom half was hidden under the "Your melds" panel. With
all three opponents showing melds, Computer 3's bar was cut off as well. Seen by Pedro
while testing on the phone, 2026-12-08.

## Cause

The middle of the screen stacked three opponent bars and then the Active card, in the
space between the header and the two panels pinned at the bottom (Your melds, and the
hand). The card's area took whatever height the bars left over (`activeArea` had
`flex: 1`) and centred the card in it. Opponent bars grow when they show melds, and the
bottom panels grow when the meld zone is open and the hand wraps to two rows. On a phone
that left almost no height, so the card, about 140 points tall with its label and hint,
spilled out of its area equally upwards (over the bars) and downwards (under the meld
panel, which is drawn later and so sits on top).

## Fix (2026-12-08, code only), layout chosen by Pedro

- The opponent bars and the Active card now sit side by side (`centerRow`). The bars
  take the left part and scroll if they are still too tall (`oppScroll`). The card has
  its own column on the right, as wide as the card, centred top to bottom.
- The card no longer shares height with the bars, so it can't be squeezed. The bars are
  narrower, but two melds still fit on one line.
- The red error line ("Invalid meld" and similar) moved from under the card to a
  full-width line under the bars and the card, because the card column is too narrow
  for it.

Turned down: keeping the card below the bars and scrolling the bars to make room
(simplest change, but Computer 3 and the turn marker could end up hidden until you
scroll).

The bars should only need to scroll in an extreme case. That scrolling is a safety net,
not a layout a normal game should show.

## Verified 2026-12-08

- Before the fix, `activeArea` had `flex: 1`, `justifyContent: "center"`, and sat below
  the `oppStack` inside `centerSection`: **true**, `git show HEAD:screens/ConquianGameScreen.js`.
- After the fix, `centerRow` is a row holding a `ScrollView` (`oppScroll`, `flex: 1`)
  and `activeArea` with no `flex`; `statusMsg` renders after `centerRow`: **true**.
- No hooks were added or moved: **true**.
- `npx expo export:embed --platform android` bundles, and the bundle contains
  `oppScroll`: **true**.
- No test renders this screen, so there is no automated check of the layout.
- Looks right on a device: **unclear**. The installed preview APK has the old code;
  this needs the next build. Hence `partial`.

## Device check

1. Start a single-player Conquián game with 3 computer opponents.
2. The Active card shows to the right of the opponent bars, fully visible, with its blue
   frame and "Drag or tap" hint.
3. Play until all three opponents have melds, with "Your melds" open and 6 or more cards
   in your hand. The card stays fully visible and doesn't cover any bar; no bar is cut
   off by the Your melds panel.
4. Drag the Active card into the New Meld zone, and tap it to take. Both still work.
5. Try an invalid meld. The red error line shows under the bars and is readable.
6. Start a 2-player game (1 opponent). The card still shows beside the one bar.
