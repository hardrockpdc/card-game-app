// Pyramid rules (game/solitaire.js). Standard Pyramid: every card is dealt face
// up; an uncovered card pairs with another uncovered card or the waste top when
// the ranks sum to 13; a King comes off on its own at any time.
import {
  createSolitaireState,
  solitaireReducer,
  tapAction,
  getHint,
} from "../game/solitaire";

const SYMBOLS = { hearts: "♥", diamonds: "♦", clubs: "♣", spades: "♠" };
const mk = (suit, rank) => ({
  id: `${rank}-${suit}`,
  suit,
  rank,
  color: suit === "hearts" || suit === "diamonds" ? "red" : "black",
  symbol: SYMBOLS[suit],
  rankLabel: String(rank),
  faceUp: true,
});

const pyramid = (overrides = {}) => ({
  variantId: "pyramid",
  status: "playing",
  moves: 0,
  pairs: 0,
  history: [],
  stock: [],
  waste: [],
  pyramidRows: [],
  selected: null,
  ...overrides,
});

const tap = (state, row, col) =>
  solitaireReducer(state, tapAction({ type: "pyramid", row, col }));

// Two-row board: row 0's card is covered by both row-1 cards.
//      [2♣]
//   [6♠] [7♥]
const twoRow = () => [[mk("clubs", 2)], [mk("spades", 6), mk("hearts", 7)]];

describe("Pyramid — deal", () => {
  test("every board card is dealt face up", () => {
    const state = createSolitaireState("pyramid");
    const cards = state.pyramidRows.flat().filter(Boolean);
    expect(cards).toHaveLength(28);
    expect(cards.every((c) => c.faceUp)).toBe(true);
  });
});

describe("Pyramid — pairing", () => {
  test("two uncovered board cards that sum to 13 come off together", () => {
    let s = pyramid({ pyramidRows: twoRow(), stock: [mk("diamonds", 1)] });
    s = tap(s, 1, 0); // select 6♠
    expect(s.selected).toEqual({ type: "pyramid", row: 1, col: 0 });
    s = tap(s, 1, 1); // 7♥ → 6 + 7 = 13
    expect(s.pyramidRows[1]).toEqual([null, null]);
    expect(s.pyramidRows[0][0]).not.toBeNull();
    expect(s.pairs).toBe(1);
    expect(s.selected).toBeNull();
  });

  test("a covered card cannot be selected or paired", () => {
    const s = pyramid({ pyramidRows: twoRow(), stock: [mk("diamonds", 1)] });
    const next = tap(s, 0, 0);
    expect(next.selected).toBeNull();
    expect(next.pyramidRows).toEqual(s.pyramidRows);
  });

  test("a second card that does not sum to 13 moves the selection", () => {
    const rows = [[mk("clubs", 2)], [mk("spades", 6), mk("hearts", 5)]];
    // The stock 7 keeps the game alive (7 + 6), so it isn't scored as stuck.
    let s = pyramid({ pyramidRows: rows, stock: [mk("diamonds", 7)] });
    s = tap(s, 1, 0);
    s = tap(s, 1, 1);
    expect(s.selected).toEqual({ type: "pyramid", row: 1, col: 1 });
    expect(s.pairs).toBe(0);
  });

  test("a board pair wins over the waste when a card is already selected", () => {
    // Waste top 7♦ also pairs with the 6♠, but the player chose 7♥ first.
    let s = pyramid({
      pyramidRows: twoRow(),
      waste: [mk("diamonds", 7)],
      stock: [mk("diamonds", 1)],
    });
    s = tap(s, 1, 1); // 7♥ + waste 7♦ = 14, so this just selects it
    s = tap(s, 1, 0); // 6♠ pairs with the selected 7♥, not the waste
    expect(s.pyramidRows[1]).toEqual([null, null]);
    expect(s.waste).toHaveLength(1);
  });

  test("one tap still pairs an uncovered card with the waste top", () => {
    const s = tap(
      pyramid({ pyramidRows: [[mk("spades", 7)]], waste: [mk("hearts", 6)] }),
      0,
      0,
    );
    expect(s.pyramidRows[0][0]).toBeNull();
    expect(s.waste).toHaveLength(0);
    expect(s.status).toBe("won");
  });

  test("a King comes off even when the waste has a card", () => {
    const s = tap(
      pyramid({
        pyramidRows: [[mk("clubs", 2)], [mk("spades", 13), mk("hearts", 4)]],
        waste: [mk("diamonds", 5)],
        stock: [mk("diamonds", 1)],
      }),
      1,
      0,
    );
    expect(s.pyramidRows[1][0]).toBeNull();
    expect(s.waste).toHaveLength(1);
  });
});

describe("Pyramid — waste King", () => {
  test("tapping a King on the waste discards it", () => {
    const s = solitaireReducer(
      pyramid({
        pyramidRows: twoRow(),
        waste: [mk("hearts", 4), mk("clubs", 13)],
        stock: [mk("diamonds", 1)],
      }),
      tapAction({ type: "waste" }),
    );
    expect(s.waste).toEqual([mk("hearts", 4)]);
    expect(s.moves).toBe(1);
  });
});

describe("Pyramid — end of game", () => {
  test("stuck when the stock is empty and nothing pairs", () => {
    const rows = [[mk("clubs", 2)], [mk("spades", 3), mk("hearts", 4)]];
    const s = solitaireReducer(
      pyramid({ pyramidRows: rows, waste: [mk("diamonds", 5)] }),
      tapAction({ type: "stock" }),
    );
    expect(s.status).toBe("stuck");
  });

  test("not stuck while a stock card can still pair after a redeal", () => {
    const rows = [[mk("clubs", 2)], [mk("spades", 3), mk("hearts", 4)]];
    const s = solitaireReducer(
      pyramid({
        pyramidRows: rows,
        stock: [mk("diamonds", 10)], // 10 + 3 = 13, reachable by drawing
      }),
      tapAction({ type: "pyramid", row: 1, col: 1 }),
    );
    expect(s.status).toBe("playing");
  });

  test("not stuck while two uncovered board cards can still pair", () => {
    const s = solitaireReducer(
      pyramid({ pyramidRows: twoRow(), waste: [mk("diamonds", 5)] }),
      tapAction({ type: "stock" }),
    );
    expect(s.status).toBe("playing");
  });
});

describe("Pyramid — hints", () => {
  test("points at a board pair when no waste pair or King exists", () => {
    const hint = getHint(pyramid({ pyramidRows: twoRow() }));
    expect(hint?.source?.type).toBe("pyramid");
    expect(hint?.target?.type).toBe("pyramid");
    const ranks = [hint.source, hint.target]
      .map((t) => twoRow()[t.row][t.col].rank)
      .sort((a, b) => a - b);
    expect(ranks).toEqual([6, 7]);
  });

  test("never points at a covered card", () => {
    // The covered 6♣ would pair with the uncovered 7♥ if it were free.
    const rows = [[mk("clubs", 6)], [mk("spades", 2), mk("hearts", 7)]];
    const hint = getHint(pyramid({ pyramidRows: rows, stock: [mk("diamonds", 1)] }));
    expect(hint).toEqual({ source: { type: "stock" } });
  });
});
