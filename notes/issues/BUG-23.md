---
id: BUG-23
type: bug
area: solitaire
status: partial
severity: medium
opened: 2026-12-05
verified: 2026-12-05
evidence: "Before the fix, game/solitaire.js handlePyramidTap paired a board card only with the waste top, removed a King only when the waste was empty, and syncPyramidVisibility dealt covered cards face down; pyramidHasMoves returned true whenever the stock or waste held a card, so a dead game never ended. Fixed in code 2026-12-05: all cards face up, playability from isPyramidExposed, board-to-board pairs, Kings removable from the board or the waste at any time, accurate stuck detection, hints for board pairs. __tests__/solitaire.pyramid.test.js (13 tests) failed 8 of 13 before the fix; 52 suites / 612 tests green after; Android bundle exports. Not yet played on a device"
---

## Problem

Pyramid did not play by Pyramid's rules, which made it mostly luck. Raised as an open
question in the 2026-09-08 and 2026-09-09 session notes (face-down deal); the code check
on 2026-12-05 found the larger problems.

- **Two board cards could never pair.** `handlePyramidTap` only paired a board card with the
  waste top. In standard Pyramid most pairs are two uncovered board cards.
- **Kings only came off when the waste was empty.** The King branch ran only when there was
  no waste top. A King on the waste could not be discarded at all.
- **Covered cards were dealt face down.** Standard Pyramid deals everything face up.
- **A dead game never ended.** `pyramidHasMoves` returned true whenever the stock or waste
  held any card. The stock recycles the waste forever (`drawOneFromStock`), so the player
  could draw in circles with no "No legal moves left".

## Fix (2026-12-05, code only)

All in `game/solitaire.js`, plus two small screen changes:

- `syncPyramidVisibility` deals every card face up. Whether a card can be played comes from
  `isPyramidExposed`. `faceUp` no longer decides it anywhere in Pyramid.
- Tap rules: a King comes off on its own, from the board or the waste. A selected board card
  pairs with a second one summing to 13, and that takes priority over the waste. Otherwise a
  card summing to 13 with the waste top pairs with it in one tap, as before.
- `pyramidHasMoves` counts the free board cards plus every stock/waste card, since all of
  them reach the waste top eventually. It returns false only when no King and no 13-pair is
  reachable.
- `getPyramidHint` skips covered cards and can point at a board pair.
  `screens/SolitaireGameScreen.js`: `isHintPyramid` highlights both cards of a pair, and the
  two Pyramid renders disable covered cards with `isPyramidBoardExposed` rather than
  `!card.faceUp`. Covered cards also get a new `blocked` prop on `CardSlot`, which dims
  them to 0.55 opacity, so face-up cards that can't be played don't look playable. TriPeaks is unchanged; standard TriPeaks does deal covered cards face down.

Not done: pairing the waste top with the stock top, which some Pyramid rule sets allow.

## Verified 2026-12-05

- No Pyramid function (`handlePyramidTap`, `pyramidHasMoves`, `getPyramidHint`,
  `syncPyramidVisibility`) reads `.faceUp` any more — **true**, 0 reads each.
- Both Pyramid renders use `isPyramidBoardExposed(state.pyramidRows, rowIndex, colIndex)`
  for `disabled` and `blocked` — **true**, 4 uses in `screens/SolitaireGameScreen.js`.
- `__tests__/solitaire.pyramid.test.js` has 13 tests; 8 failed against the old code, all
  pass now; full suite 52 suites / 612 tests — **true** (run 2026-12-05).
- `npx expo export --platform android` bundles — **true** (2026-12-05).
- Plays correctly on a device — **unclear**, not yet tried. Hence `partial`.

## Device check still needed (why this is `partial`)

1. New Pyramid game: all 28 cards face up. Covered cards look and act blocked.
2. Tap an uncovered 6, then an uncovered 7: both come off.
3. A King comes off with one tap, on the board or on top of the waste.
4. Hint highlights both cards of a board pair.
5. Play until stuck: "No legal moves left" appears instead of endless drawing.
6. A Pyramid game saved before this change still loads. Its covered cards show face down
   until the first pair is removed, then everything turns face up. Cosmetic only.
