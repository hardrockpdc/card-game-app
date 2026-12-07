---
id: BUG-24
type: bug
area: poker
status: fixed
severity: medium
opened: 2026-12-05
verified: 2026-12-07
evidence: "Before the fix, Seven Card Stud used the Hold'em blinds: PokerGameScreen.js initDeal posted SMALL_BLIND/BIG_BLIND (10/20) for every variant, and advanceBettingRound started every later street on the dealer's left. Fixed in code 2026-12-05: the sevenCardStud config has ante 5 and bringIn 10; initDeal's stud branch (PokerGameScreen.js:124-146) posts them through postStudForcedBets; advanceBettingRound (:278) starts streets 4 to 7 at findStudBestShowingSeat; the header reads 'Ante 5 · Bring-in 10' for stud. __tests__/poker.stud.test.js gained 23 tests, all failing before the change; 52 suites / 636 tests green after. Played on the device 2026-12-07 (versionCode 10 preview build, driven over adb, one computer opponent): all five device checks passed. Not seen on a device: a table of three or more"
---

## Problem

Seven Card Stud bet like Hold'em. [[BUG-11]] made it deal like stud (three cards, then
one per street, three down and four up) but left the betting as it was:

- **Blinds instead of an ante and a bring-in.** The two seats left of the dealer posted
  10 and 20 every hand. Real stud has every player ante, and the player with the lowest
  face-up card is forced to open (the bring-in).
- **Action order never looked at the cards.** Every street started on the dealer's left.
  In stud the bring-in decides who acts on third street, and the best face-up hand acts
  first on every street after that.
- **The header said "Blinds 10/20"** for stud.

## Fix (2026-12-05, code only)

Rules now used for Seven Card Stud:

1. Every player antes 5 at the start of each hand. No blinds.
2. The lowest door card (the first face-up card) brings in for 10. Aces are high. Equal
   ranks go by suit, lowest first: clubs, diamonds, hearts, spades. Betting starts on the
   bring-in's left, and the bring-in acts last.
3. On streets 4 to 7 the best face-up cards act first: four of a kind, then three of a
   kind, two pair, one pair, high card. Straights and flushes don't count on the up
   cards. A tie goes to the seat nearest the dealer's left.
4. The header shows "Ante 5 · Bring-in 10".

Betting stays no-limit, the same as every other variant in the app. Real stud is usually
fixed-limit; that is deliberately not done.

Code:

- `game/poker.js`: `ante` and `bringIn` on the `sevenCardStud` config, and four pure
  functions: `getStudUpCards`, `findStudBringInSeat`, `findStudBestShowingSeat` and
  `postStudForcedBets`. The ante goes to `committed` (dead money that side pots count)
  and never to `bet`, so nobody has to "call" an ante. The bring-in is a live `bet`.
- `screens/PokerGameScreen.js`: `initDeal` has a stud branch that uses
  `postStudForcedBets`; the blind branch is unchanged. `advanceBettingRound` starts stud
  streets at the best-showing seat (if that player is all-in, the next seat round from
  them goes first). The header picks its text from the config.

Edge cases, all covered by tests in `__tests__/poker.stud.test.js`:

- A stack smaller than the ante posts what it has and is all-in. An all-in player can't
  bring in, so the bring-in passes to the lowest door card among players with chips left.
- A bring-in with fewer than 10 chips left posts what it has and is all-in. The bet to
  call is then that smaller amount.

Not covered by a test: if everyone folds to the bring-in, the existing fold path
(`checkOneLeft`) gives them the pot. That path is shared with the blind games.

`minRaise` is still `BIG_BLIND` (20) in stud, so the smallest raise over the bring-in is
to 30. The computer players only read `minRaise`, not the blind amounts, so they needed
no change.

## Verified 2026-12-05

- Before the fix, every variant posted blinds and every later street started on the
  dealer's left: **true**, from `git show HEAD:screens/PokerGameScreen.js` (`sbAmt` at
  :124, the `j = 1 … n` order loop from `dealerIdx` at :244, "Blinds" header at :1166).
- `sevenCardStud` has `ante: 5` and `bringIn: 10`: **true**, `game/poker.js:76-77`.
- The four helpers are exported: **true**, `game/poker.js:759`, `:779`, `:819`, `:840`.
- The ante goes to `committed` with `bet: 0`, and the bring-in to `bet`: **true**,
  `game/poker.js:852-853` and `:866`.
- `initDeal`'s stud branch is `PokerGameScreen.js:124-146`, the blind branch follows at
  `:146`, stud streets start at `findStudBestShowingSeat` from `:278`, and the header text
  is at `:1213`: **true**.
- `pokerAIAction` reads no `BIG_BLIND`/`SMALL_BLIND`, only `state.minRaise`: **true**,
  0 matches in the function.
- 23 new tests in `__tests__/poker.stud.test.js` (33 in the file, 10 before) failed
  before the code existed and pass now; full suite 52 suites / 636 tests: **true**.
- `npx expo export:embed --platform android` bundles, and the bundle contains the new
  header text: **true**.
- All hooks in `PokerGameScreen` sit above its first early return: **true** (no hooks
  were added).
- Plays correctly on a device: see the 2026-12-07 check below.

## Device check list (written 2026-12-05)

1. Start a single-player Seven Card Stud game. The header reads "Ante 5 · Bring-in 10".
2. First hand: every stack drops by 5, and the player with the lowest face-up card has 10
   in front of them. The pot reads 5 × players + 10.
3. The player left of the bring-in acts first, and the bring-in acts last.
4. On fourth street, whoever shows the best up cards (a pair beats no pair) acts first.
5. Hold'em, Omaha and Five Card Draw still show "Blinds 10/20" and post blinds as before.

## Device check 2026-12-07 (now `fixed`)

Played on Pedro's phone, installed preview APK (versionCode 10), driven over Wireless
debugging with adb taps and screenshots. Single player, Medium, one computer opponent.
The first hand was a saved game from an older app version (two cards each, blinds 10/20);
folding it let the next hand deal under the new code.

1. Header reads "Ante 5 · Bring-in 10": **true**.
2. Antes and bring-in: **true**. Hand 1: the computer's stack went 110 to 105 (ante); Pedro
   anted and brought in 10 with a 3♦ door card. Hand 2: the computer's Q♦ was lower than
   Pedro's A♣, so the computer brought in (stack 105 to 90) and the pot read 20, which
   is 5 × 2 + 10.
3. Bring-in acts last: **true**. In hand 1 the computer acted first and folded, and the
   bring-in won the 20 pot, which also exercises the fold path no test covers. In hand 2
   Pedro acted first and the bring-in acted after his call.
4. Best showing hand acts first on streets 4 to 7: **true**. In hand 2 Pedro was the dealer
   (🎩, `PokerGameScreen.js:1371`), so the old rule would have started every street with
   the computer. Pedro acted first on every street (A-high over Q-high, then a showing
   pair of aces over a pair of jacks). No "Computer checks" line appeared before his turn,
   and that line is cleared at the start of each street (`:321`), so the computer had not
   acted first. The seventh card was dealt face down. The showdown paid the pot correctly
   (80 to 110).
5. Other variants unchanged: **true** for Texas Hold'em ("Blinds 10/20", posts 10 and 20).
   Omaha and Five Card Draw were not opened; they take the same blind branch.

Not seen on a device: three or more players, and the short-stack all-in cases. Unit tests
cover both.

Seen while testing, filed separately if wanted: the showdown banner says "Peter win!" for a
single winner (`PokerGameScreen.js:1355` and `:1524` always use "win"). It predates this
fix.
