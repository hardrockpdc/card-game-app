// Seven Card Stud is the one variant where some of a player's cards are public
// while the hand is still live, so the redaction that decides which is
// security-relevant: a bug here leaks hole cards to opponents over the network.
import {
  POKER_VARIANTS,
  getPokerVariantConfig,
  redactStudHand,
  evaluatePokerVariantHand,
  getStudUpCards,
  findStudBringInSeat,
  findStudBestShowingSeat,
  postStudForcedBets,
} from "../game/poker";

const card = (rank, suit) => ({ rank, suit, id: rank + suit });

const sevenCards = [
  card("A", "♠"), // 0 down
  card("K", "♠"), // 1 down
  card("Q", "♠"), // 2 up
  card("J", "♠"), // 3 up
  card("9", "♥"), // 4 up
  card("4", "♦"), // 5 up
  card("2", "♣"), // 6 down
];

describe("stud config", () => {
  const stud = POKER_VARIANTS.sevenCardStud;

  test("deals seven cards across five streets", () => {
    expect(stud.studDealCounts.reduce((a, b) => a + b, 0)).toBe(
      stud.holeCardCount,
    );
    expect(stud.studDealCounts).toHaveLength(
      stud.communityRevealCounts.length,
    );
  });

  test("never puts cards on a shared board", () => {
    expect(stud.usesCommunityCards).toBe(false);
    expect(stud.communityRevealCounts.every((count) => count === 0)).toBe(true);
  });

  test("keeps three cards down, leaving four up", () => {
    expect(stud.studDownCardIndexes).toHaveLength(3);
    expect(stud.holeCardCount - stud.studDownCardIndexes.length).toBe(4);
  });
});

describe("redactStudHand", () => {
  test("hides exactly the down cards and keeps their positions", () => {
    const shown = redactStudHand(sevenCards, "sevenCardStud");
    expect(shown).toHaveLength(7);
    const downIndexes = getPokerVariantConfig("sevenCardStud")
      .studDownCardIndexes;
    shown.forEach((c, index) => {
      if (downIndexes.includes(index)) expect(c).toBeNull();
      else expect(c).toEqual(sevenCards[index]);
    });
  });

  test("leaks nothing about a down card — not even the rank", () => {
    const shown = redactStudHand(sevenCards, "sevenCardStud");
    const serialised = JSON.stringify(shown);
    // The two down aces/kings must not appear anywhere in what is published.
    expect(serialised).not.toContain("A♠");
    expect(serialised).not.toContain("K♠");
    expect(serialised).not.toContain("2♣");
    // ...while the up cards must.
    expect(serialised).toContain("Q♠");
    expect(serialised).toContain("9♥");
  });

  test("redacts a partial hand mid-street without inventing cards", () => {
    const thirdStreet = sevenCards.slice(0, 3);
    const shown = redactStudHand(thirdStreet, "sevenCardStud");
    expect(shown).toEqual([null, null, sevenCards[2]]);
  });

  test("publishes nothing for variants that are not stud", () => {
    expect(redactStudHand(sevenCards, "texasHoldem")).toEqual([]);
    expect(redactStudHand(sevenCards, "omaha")).toEqual([]);
    expect(redactStudHand(sevenCards, "fiveCardDraw")).toEqual([]);
  });
});

describe("stud scoring uses the best five of all seven", () => {
  test("finds a flush spread across down and up cards", () => {
    const r = evaluatePokerVariantHand({
      variant: "sevenCardStud",
      holeCards: sevenCards,
      communityCards: [],
    });
    // A♠ K♠ Q♠ J♠ plus no fifth spade -> not a flush; best is ace high straight? no.
    // A-K-Q-J with a 9,4,2 offsuit: highest is ace-high, nothing made.
    expect(r).not.toBeNull();
    expect(r.category).toBe(0);
  });

  test("four to a flush plus a fifth of the suit does make a flush", () => {
    const r = evaluatePokerVariantHand({
      variant: "sevenCardStud",
      holeCards: [
        card("A", "♠"),
        card("K", "♠"),
        card("Q", "♠"),
        card("J", "♠"),
        card("3", "♠"),
        card("4", "♦"),
        card("2", "♣"),
      ],
      communityCards: [],
    });
    expect(r.category).toBe(5); // flush
  });
});

describe("stud forced bets config", () => {
  test("stud antes 5 and brings in for 10", () => {
    expect(POKER_VARIANTS.sevenCardStud.ante).toBe(5);
    expect(POKER_VARIANTS.sevenCardStud.bringIn).toBe(10);
  });

  test("blind games have no ante or bring-in", () => {
    for (const key of ["texasHoldem", "omaha", "fiveCardDraw"]) {
      expect(POKER_VARIANTS[key].ante).toBeUndefined();
      expect(POKER_VARIANTS[key].bringIn).toBeUndefined();
    }
  });
});

describe("getStudUpCards", () => {
  test("returns only the face-up cards, in deal order", () => {
    expect(getStudUpCards(sevenCards)).toEqual([
      sevenCards[2],
      sevenCards[3],
      sevenCards[4],
      sevenCards[5],
    ]);
  });

  test("on third street the door card is the only up card", () => {
    expect(getStudUpCards(sevenCards.slice(0, 3))).toEqual([sevenCards[2]]);
  });

  test("non-stud variants show nothing", () => {
    expect(getStudUpCards(sevenCards, "texasHoldem")).toEqual([]);
  });
});

describe("findStudBringInSeat", () => {
  test("the lowest door card brings in", () => {
    expect(
      findStudBringInSeat([card("K", "♥"), card("3", "♦"), card("9", "♣")]),
    ).toBe(1);
  });

  test("aces are high, so an ace never brings in over a king", () => {
    expect(findStudBringInSeat([card("A", "♣"), card("K", "♦")])).toBe(1);
  });

  test("equal ranks go by suit: clubs, diamonds, hearts, spades", () => {
    expect(
      findStudBringInSeat([card("5", "♠"), card("5", "♣"), card("5", "♥")]),
    ).toBe(1);
    expect(
      findStudBringInSeat([card("5", "♥"), card("5", "♦"), card("5", "♠")]),
    ).toBe(1);
  });

  test("reads the deck's spelled-out suit names too", () => {
    const deckCard = (rank, suit) => ({ rank, suit, id: `${rank}-${suit}` });
    expect(
      findStudBringInSeat([deckCard("5", "spades"), deckCard("5", "diamonds")]),
    ).toBe(1);
  });

  test("skips seats that cannot post (null)", () => {
    expect(
      findStudBringInSeat([null, card("9", "♥"), null, card("7", "♠")]),
    ).toBe(3);
  });

  test("returns -1 when nobody can post", () => {
    expect(findStudBringInSeat([null, null])).toBe(-1);
  });
});

describe("findStudBestShowingSeat", () => {
  const ladder = [
    [card("2", "♣"), card("5", "♦"), card("9", "♥"), card("A", "♠")], // high card
    [card("3", "♣"), card("3", "♦"), card("8", "♥"), card("K", "♠")], // pair
    [card("4", "♣"), card("4", "♦"), card("6", "♥"), card("6", "♠")], // two pair
    [card("7", "♣"), card("7", "♦"), card("7", "♥"), card("2", "♠")], // trips
    [card("J", "♣"), card("J", "♦"), card("J", "♥"), card("J", "♠")], // quads
  ];

  test("quads beat trips beat two pair beat a pair beat high card", () => {
    // Knock out the winner each time; the next rung down must win.
    for (let best = 4; best >= 1; best -= 1) {
      const seats = ladder.map((hand, i) => (i <= best ? hand : null));
      expect(findStudBestShowingSeat(seats, 0)).toBe(best);
    }
  });

  test("a higher pair beats a lower pair", () => {
    const seats = [
      [card("9", "♣"), card("9", "♦"), card("2", "♥")],
      [card("J", "♣"), card("J", "♦"), card("3", "♥")],
    ];
    expect(findStudBestShowingSeat(seats, 0)).toBe(1);
  });

  test("the kicker decides between equal pairs", () => {
    const seats = [
      [card("9", "♣"), card("9", "♦"), card("K", "♥")],
      [card("9", "♥"), card("9", "♠"), card("Q", "♣")],
    ];
    expect(findStudBestShowingSeat(seats, 1)).toBe(0);
  });

  test("high cards compare from the top down", () => {
    const seats = [
      [card("A", "♣"), card("7", "♦")],
      [card("A", "♦"), card("9", "♣")],
    ];
    expect(findStudBestShowingSeat(seats, 0)).toBe(1);
  });

  test("four suited up cards still count only as high card", () => {
    const seats = [
      [card("2", "♠"), card("5", "♠"), card("8", "♠"), card("J", "♠")],
      [card("A", "♣"), card("K", "♦"), card("3", "♥"), card("4", "♣")],
    ];
    expect(findStudBestShowingSeat(seats, 0)).toBe(1);
  });

  test("a tie goes to the seat nearest the dealer's left", () => {
    const seats = [
      [card("K", "♣"), card("7", "♦")],
      [card("K", "♦"), card("7", "♣")],
      [card("K", "♥"), card("7", "♠")],
    ];
    expect(findStudBestShowingSeat(seats, 0)).toBe(1);
    expect(findStudBestShowingSeat(seats, 1)).toBe(2);
    expect(findStudBestShowingSeat(seats, 2)).toBe(0);
  });

  test("skips folded seats (null)", () => {
    const seats = [null, [card("2", "♣"), card("3", "♦")], null];
    expect(findStudBestShowingSeat(seats, 0)).toBe(1);
  });

  test("returns -1 when no seat is left", () => {
    expect(findStudBestShowingSeat([null, null], 0)).toBe(-1);
  });
});

describe("postStudForcedBets", () => {
  const doors = [card("K", "♥"), card("3", "♦"), card("9", "♣")];

  test("everyone antes and the lowest door card brings in", () => {
    const r = postStudForcedBets({
      stacks: [500, 500, 500],
      doorCards: doors,
      ante: 5,
      bringIn: 10,
    });
    expect(r.bringInSeat).toBe(1);
    expect(r.pot).toBe(5 * 3 + 10);
    expect(r.currentBet).toBe(10);
    expect(r.seats.map((s) => s.chips)).toEqual([495, 485, 495]);
  });

  test("antes are dead money: committed, not part of the bet to call", () => {
    const r = postStudForcedBets({
      stacks: [500, 500, 500],
      doorCards: doors,
      ante: 5,
      bringIn: 10,
    });
    expect(r.seats.map((s) => s.committed)).toEqual([5, 5, 5]);
    expect(r.seats.map((s) => s.bet)).toEqual([0, 10, 0]);
  });

  test("a stack that cannot cover the ante goes all-in and cannot bring in", () => {
    const r = postStudForcedBets({
      stacks: [100, 3, 100],
      doorCards: doors, // seat 1 has the lowest door card
      ante: 5,
      bringIn: 10,
    });
    expect(r.seats[1]).toMatchObject({ chips: 0, committed: 3, allIn: true });
    expect(r.bringInSeat).toBe(2); // 9♣ is the lowest left
    expect(r.pot).toBe(5 + 3 + 5 + 10);
  });

  test("a short bring-in posts what it has and goes all-in", () => {
    const r = postStudForcedBets({
      stacks: [100, 12, 100],
      doorCards: doors,
      ante: 5,
      bringIn: 10,
    });
    expect(r.bringInSeat).toBe(1);
    expect(r.seats[1]).toMatchObject({ chips: 0, bet: 7, allIn: true });
    expect(r.currentBet).toBe(7);
    expect(r.pot).toBe(5 * 3 + 7);
  });

  test("an exact ante leaves the player all-in with nothing to bring in", () => {
    const r = postStudForcedBets({
      stacks: [100, 5, 100],
      doorCards: doors,
      ante: 5,
      bringIn: 10,
    });
    expect(r.seats[1]).toMatchObject({ chips: 0, allIn: true });
    expect(r.bringInSeat).toBe(2);
  });
});
