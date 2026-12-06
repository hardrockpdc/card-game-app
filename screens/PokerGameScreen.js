import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Alert,
  BackHandler,
  AccessibilityInfo,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { HapticTouchable as TouchableOpacity } from "../components/Haptic";
import { createDeck, shuffleDeck } from "../game/deck";
import { addCoins } from "../game/wallet";
import { getWinReward } from "../game/rewards";
import { saveGame, loadGame, clearGame } from "../game/gameSaves";
import { recordWin } from "../game/profile";
import { hapticWin, hapticLose } from "../game/haptics";
import { playSound } from "../game/sounds";
import Card from "../components/Card";
import { scale, scaleFont } from "../game/responsive";
import GameHeader from "../components/GameHeader";
import EndOfRoundModal from "../components/EndOfRoundModal";
import YourTurnBanner from "../components/YourTurnBanner";
import useYourTurnBanner from "../components/useYourTurnBanner";
import {
  setServerListeners,
  broadcastToClients,
  sendToClient,
  setClientListeners,
  sendToHost,
  stopServer,
  disconnectFromHost,
} from "../game/GameNetwork";
import {
  POKER_VARIANTS,
  getPokerVariantConfig,
  evaluatePokerVariantHand,
  comparePokerScores,
  getPokerHandLabel,
  getCardValue,
  drawReplacementCards,
  chooseFiveCardDrawDiscards,
  redactStudHand,
  getStudUpCards,
  findStudBestShowingSeat,
  postStudForcedBets,
} from "../game/poker";
import { getTableTheme } from "../game/tableThemes";
import {
  POKER_TABLES,
  getPokerTableId,
  setPokerTable,
  subscribePokerTable,
} from "../game/pokerTheme";
import TableThemePicker from "../components/TableThemePicker";
import ProfileAvatar from "../components/ProfileAvatar";
import useMultiplayerAvatars from "../components/useMultiplayerAvatars";

const AI_MOVE_DELAY_MS = 700; // delay between AI opponent moves (ms)

const BG = getTableTheme("poker").table;

// ─── Constants ───────────────────────────────────────────────────────────────

const STARTING_CHIPS = 500;
// Coins for winning a single-player tournament (MP poker rewards TBD — the win
// is only detected in the isSinglePlayer branch today).
const POKER_WIN_REWARD = getWinReward("poker", false);
const SMALL_BLIND = 10;
const BIG_BLIND = 20;

// Betting rounds in order. How many of these a variant actually uses is decided
// by its communityRevealCounts: Hold'em and Omaha reveal [0,3,4,5] and so play
// all four, while Five Card Draw and Seven Card Stud reveal [0] and play one.
const BETTING_PHASES = ["preflop", "flop", "turn", "river", "fifth"];

// ─── Game logic ───────────────────────────────────────────────────────────────

function initDeal(
  playerList,
  dealerIdx,
  prevChips,
  startingChips = STARTING_CHIPS,
  variant = "texasHoldem",
) {
  // Every variant-specific number comes from POKER_VARIANTS. Hard-coding two
  // hole cards here is what made Omaha, Five Card Draw and Seven Card Stud all
  // deal like Hold'em regardless of what the player picked (BUG-11).
  const config = getPokerVariantConfig(variant);
  const deck = shuffleDeck(createDeck());
  const n = playerList.length;
  const hands = {};
  let di = 0;
  // Stud deals a street at a time, so the opening deal is only the first of
  // its studDealCounts. Every other variant gets its whole hand at once.
  const openingCards = config.studDealCounts
    ? config.studDealCounts[0]
    : config.holeCardCount;
  for (const p of playerList) {
    const hand = [];
    for (let k = 0; k < openingCards; k += 1) hand.push(deck[di++]);
    hands[String(p.id)] = hand;
  }

  const playerStates = {};
  for (const p of playerList) {
    playerStates[String(p.id)] = {
      chips: prevChips
        ? (prevChips[String(p.id)] ?? startingChips)
        : startingChips,
      bet: 0,
      // Total chips committed to the pot across the WHOLE hand (all rounds).
      // `bet` resets each round; `committed` does not — it's what side pots need.
      committed: 0,
      folded: false,
      allIn: false,
    };
  }

  let firstToAct;
  let pot;
  let currentBet;
  if (config.ante) {
    // Stud: antes from everyone, then the lowest door card brings in. Action
    // starts on the bring-in's left, so the bring-in acts last, the way the
    // big blind does in Hold'em.
    const pids = playerList.map((p) => String(p.id));
    const forced = postStudForcedBets({
      stacks: pids.map((pid) => playerStates[pid].chips),
      doorCards: pids.map(
        (pid) => getStudUpCards(hands[pid], config.key)[0] ?? null,
      ),
      ante: config.ante,
      bringIn: config.bringIn,
    });
    pids.forEach((pid, seat) => {
      playerStates[pid] = { ...playerStates[pid], ...forced.seats[seat] };
    });
    firstToAct =
      forced.bringInSeat >= 0
        ? (forced.bringInSeat + 1) % n
        : (dealerIdx + 1) % n;
    pot = forced.pot;
    currentBet = forced.currentBet;
  } else {
    const sbIdx = n === 2 ? dealerIdx : (dealerIdx + 1) % n;
    const bbIdx = n === 2 ? (dealerIdx + 1) % n : (dealerIdx + 2) % n;
    firstToAct = (bbIdx + 1) % n;

    const sbPid = String(playerList[sbIdx].id);
    const bbPid = String(playerList[bbIdx].id);
    const sbAmt = Math.min(SMALL_BLIND, playerStates[sbPid].chips);
    const bbAmt = Math.min(BIG_BLIND, playerStates[bbPid].chips);

    playerStates[sbPid].chips -= sbAmt;
    playerStates[sbPid].bet = sbAmt;
    if (playerStates[sbPid].chips === 0) playerStates[sbPid].allIn = true;
    playerStates[bbPid].chips -= bbAmt;
    playerStates[bbPid].bet = bbAmt;
    if (playerStates[bbPid].chips === 0) playerStates[bbPid].allIn = true;
    pot = sbAmt + bbAmt;
    currentBet = bbAmt;
  }

  // playersToAct: ordered queue of player indices still to act
  const toAct = [];
  for (let j = 0; j < n; j++) {
    const idx = (firstToAct + j) % n;
    const ps = playerStates[String(playerList[idx].id)];
    if (!ps.folded && !ps.allIn) toAct.push(idx);
  }

  return {
    phase: "preflop",
    variant: config.key,
    deck: deck.slice(di),
    communityCards: [],
    hands,
    pot,
    playerStates,
    currentPlayerIndex: toAct[0] ?? firstToAct,
    currentBet,
    minRaise: BIG_BLIND,
    toAct,
    dealerIdx,
    lastAction: null,
    players: playerList,
    winner: null,
    handResult: null,
  };
}

function getActivePids(state) {
  return state.players
    .filter((p) => !state.playerStates[String(p.id)].folded)
    .map((p) => String(p.id));
}

function checkOneLeft(state, newPS) {
  const active = state.players.filter((p) => !newPS[String(p.id)].folded);
  if (active.length > 1) return null;
  const winner = active[0] || state.players[0];
  const wid = String(winner.id);
  const finalPS = {
    ...newPS,
    [wid]: { ...newPS[wid], chips: newPS[wid].chips + state.pot },
  };
  return {
    ...state,
    phase: "showdown",
    playerStates: finalPS,
    winner,
    handResult: { type: "fold", winnerName: winner.name, hands: state.hands },
  };
}

function advanceBettingRound(state) {
  // Reset bets for new round, folding each player's round bet into their
  // running total committed to the pot (used for side-pot math at showdown).
  const newPS = {};
  for (const [pid, ps] of Object.entries(state.playerStates))
    newPS[pid] = {
      ...ps,
      bet: 0,
      committed: (ps.committed || 0) + (ps.bet || 0),
    };

  // The board and the number of rounds are both read from the variant rather
  // than assumed. A variant with no community cards simply has one round and
  // falls through to the showdown below.
  const config = getPokerVariantConfig(state.variant);
  const reveals = config.communityRevealCounts;
  const nextRound = BETTING_PHASES.indexOf(state.phase) + 1;

  const newDeck = [...state.deck];
  let newCC = [...state.communityCards];

  if (nextRound <= 0 || nextRound >= reveals.length) {
    // Five Card Draw swaps cards between its two betting rounds. drawDone keeps
    // the second round from looping back into another draw.
    if (config.usesDrawPhase && !state.drawDone) {
      return startDrawPhase({ ...state, playerStates: newPS });
    }
    return doShowdown({ ...state, playerStates: newPS });
  }

  const nextPhase = BETTING_PHASES[nextRound];
  const boardTarget = reveals[nextRound];
  if (boardTarget > newCC.length) {
    newDeck.shift(); // burn card, as at a real table
    while (newCC.length < boardTarget) newCC = [...newCC, newDeck.shift()];
  }

  // Stud has no board; its street deals another card to each live player.
  let newHands = state.hands;
  if (config.studDealCounts) {
    const perStreet = config.studDealCounts[nextRound] ?? 0;
    if (perStreet > 0) {
      newHands = { ...state.hands };
      for (const p of state.players) {
        const pid = String(p.id);
        if (newPS[pid].folded) continue;
        const hand = [...(newHands[pid] || [])];
        for (let k = 0; k < perStreet; k += 1) {
          if (newDeck.length === 0) break;
          hand.push(newDeck.shift());
        }
        newHands[pid] = hand;
      }
    }
  }

  const n = state.players.length;
  // Blind games start each later street on the dealer's left. Stud starts with
  // the best face-up cards; if that player is all-in, the next seat round
  // from them goes first.
  let startIdx = (state.dealerIdx + 1) % n;
  if (config.usesStudCards) {
    const showing = state.players.map((p) => {
      const pid = String(p.id);
      return newPS[pid].folded
        ? null
        : getStudUpCards(newHands[pid] || [], config.key);
    });
    const best = findStudBestShowingSeat(showing, state.dealerIdx);
    if (best >= 0) startIdx = best;
  }
  const canAct = [];
  for (let j = 0; j < n; j++) {
    const idx = (startIdx + j) % n;
    const ps = newPS[String(state.players[idx].id)];
    if (!ps.folded && !ps.allIn) canAct.push(idx);
  }

  // If nobody can act (all all-in), run out the board
  if (canAct.length === 0) {
    let s = {
      ...state,
      phase: nextPhase,
      deck: newDeck,
      communityCards: newCC,
      hands: newHands,
      playerStates: newPS,
    };
    while (s.phase !== "showdown") s = advanceBettingRound(s);
    return s;
  }

  return {
    ...state,
    phase: nextPhase,
    deck: newDeck,
    communityCards: newCC,
    hands: newHands,
    playerStates: newPS,
    currentBet: 0,
    minRaise: BIG_BLIND,
    toAct: canAct,
    currentPlayerIndex: canAct[0],
    lastAction: null,
  };
}

// Build layered side pots from each player's total contribution. Folded players
// still contribute their chips to the pot(s) but can't win them. Returns
// [{ amount, eligible: [pid,...] }], smallest all-in layer first.
function buildSidePots(state) {
  const contrib = {};
  for (const p of state.players) {
    const ps = state.playerStates[String(p.id)];
    contrib[String(p.id)] = (ps.committed || 0) + (ps.bet || 0);
  }

  const pots = [];
  // Peel off the smallest remaining contribution level each pass.
  while (true) {
    const positive = Object.entries(contrib).filter(([, c]) => c > 0);
    if (positive.length === 0) break;
    const level = Math.min(...positive.map(([, c]) => c));

    let amount = 0;
    const contributors = [];
    for (const [pid, c] of Object.entries(contrib)) {
      if (c > 0) {
        amount += level;
        contrib[pid] = c - level;
        contributors.push(pid);
      }
    }
    const eligible = contributors.filter(
      (pid) => !state.playerStates[pid].folded,
    );
    if (amount > 0) pots.push({ amount, eligible, contributors, level });
  }
  return pots;
}

function doShowdown(state) {
  // Score every player still in the hand.
  const handDescriptions = {};
  const scores = {};
  for (const p of state.players) {
    const pid = String(p.id);
    if (state.playerStates[pid].folded) continue;
    // Omaha is the reason this must go through evaluatePokerVariantHand and
    // not a plain best-five-of-all: it is only allowed to use exactly two hole
    // cards and exactly three board cards.
    const score = evaluatePokerVariantHand({
      variant: state.variant,
      holeCards: state.hands[pid] || [],
      communityCards: state.communityCards || [],
    });
    if (!score) continue;
    handDescriptions[pid] = getPokerHandLabel(score);
    scores[pid] = score;
  }

  const newPS = { ...state.playerStates };
  const winningsByPid = {};

  // Award each side pot to the best eligible (non-folded) hand in it.
  for (const pot of buildSidePots(state)) {
    let best = null;
    for (const pid of pot.eligible) {
      const s = scores[pid];
      if (s && (!best || comparePokerScores(s.score, best.score) > 0)) best = s;
    }
    if (!best) {
      // No eligible (non-folded) winner for this layer — these are uncalled
      // chips from a folded over-bettor. Return them to the contributors.
      for (const pid of pot.contributors) {
        newPS[pid] = { ...newPS[pid], chips: newPS[pid].chips + pot.level };
      }
      continue;
    }
    const potWinners = pot.eligible.filter(
      (pid) =>
        scores[pid] && comparePokerScores(scores[pid].score, best.score) === 0,
    );
    const share = Math.floor(pot.amount / potWinners.length);
    let remainder = pot.amount - share * potWinners.length;
    for (const pid of potWinners) {
      // Distribute any odd chip(s) one at a time to the earliest winners.
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      const add = share + extra;
      newPS[pid] = { ...newPS[pid], chips: newPS[pid].chips + add };
      winningsByPid[pid] = (winningsByPid[pid] || 0) + add;
    }
  }

  // Winners for display = everyone who actually won chips from any pot.
  const winners = state.players.filter((p) => winningsByPid[String(p.id)] > 0);

  return {
    ...state,
    phase: "showdown",
    playerStates: newPS,
    winner: winners[0] || state.players[0],
    handResult: {
      type: "showdown",
      winners,
      handDescriptions,
      hands: state.hands,
      winningsByPid,
    },
  };
}

function removeToAct(toAct, idx) {
  return toAct.filter((i) => i !== idx);
}

function doFold(state) {
  const myIdx = state.currentPlayerIndex;
  const pid = String(state.players[myIdx].id);
  const name = state.players[myIdx].name;
  const newPS = {
    ...state.playerStates,
    [pid]: { ...state.playerStates[pid], folded: true },
  };
  const oneLeft = checkOneLeft(state, newPS);
  if (oneLeft) return { ...oneLeft, lastAction: `${name} folds` };
  const newToAct = removeToAct(state.toAct, myIdx);
  const s = {
    ...state,
    playerStates: newPS,
    toAct: newToAct,
    lastAction: `${name} folds`,
  };
  if (newToAct.length === 0) return advanceBettingRound(s);
  return { ...s, currentPlayerIndex: newToAct[0] };
}

function doCheck(state) {
  const myIdx = state.currentPlayerIndex;
  const name = state.players[myIdx].name;
  const newToAct = removeToAct(state.toAct, myIdx);
  const s = { ...state, toAct: newToAct, lastAction: `${name} checks` };
  if (newToAct.length === 0) return advanceBettingRound(s);
  return { ...s, currentPlayerIndex: newToAct[0] };
}

function doCall(state) {
  const myIdx = state.currentPlayerIndex;
  const pid = String(state.players[myIdx].id);
  const name = state.players[myIdx].name;
  const ps = state.playerStates[pid];
  const toCall = Math.min(state.currentBet - ps.bet, ps.chips);
  const isAllIn = toCall >= ps.chips;
  const newPS = {
    ...state.playerStates,
    [pid]: {
      ...ps,
      chips: ps.chips - toCall,
      bet: ps.bet + toCall,
      allIn: isAllIn,
    },
  };
  const newToAct = removeToAct(state.toAct, myIdx);
  const s = {
    ...state,
    playerStates: newPS,
    pot: state.pot + toCall,
    toAct: newToAct,
    lastAction: isAllIn ? `${name} is all-in!` : `${name} calls ${toCall}`,
  };
  if (newToAct.length === 0) return advanceBettingRound(s);
  return { ...s, currentPlayerIndex: newToAct[0] };
}

function doRaise(state, raiseAmount) {
  const myIdx = state.currentPlayerIndex;
  const pid = String(state.players[myIdx].id);
  const name = state.players[myIdx].name;
  const ps = state.playerStates[pid];
  const newTotal = state.currentBet + raiseAmount;
  const toAdd = Math.min(newTotal - ps.bet, ps.chips);
  const actualBet = ps.bet + toAdd;
  const isAllIn = toAdd >= ps.chips;
  const newPS = {
    ...state.playerStates,
    [pid]: { ...ps, chips: ps.chips - toAdd, bet: actualBet, allIn: isAllIn },
  };
  // Re-build toAct: all active players after raiser (except raiser)
  const n = state.players.length;
  const newToAct = [];
  for (let j = 1; j < n; j++) {
    const idx = (myIdx + j) % n;
    const p = state.players[idx];
    const pps = newPS[String(p.id)];
    if (!pps.folded && !pps.allIn) newToAct.push(idx);
  }
  const s = {
    ...state,
    playerStates: newPS,
    pot: state.pot + toAdd,
    currentBet: actualBet,
    minRaise: raiseAmount,
    toAct: newToAct,
    lastAction: isAllIn
      ? `${name} is all-in!`
      : `${name} raises to ${actualBet}`,
  };
  // If nobody else can act (everyone else folded or all-in), this raise closes
  // the round — advance instead of freezing with an empty toAct. Matches the
  // guard in doFold/doCheck/doCall.
  if (newToAct.length === 0) return advanceBettingRound(s);
  return { ...s, currentPlayerIndex: newToAct[0] };
}

function toPublic(state) {
  return {
    phase: state.phase,
    communityCards: state.communityCards,
    pot: state.pot,
    playerStates: Object.fromEntries(
      Object.entries(state.playerStates).map(([id, ps]) => [
        id,
        { chips: ps.chips, bet: ps.bet, folded: ps.folded, allIn: ps.allIn },
      ]),
    ),
    currentPlayerIndex: state.currentPlayerIndex,
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    dealerIdx: state.dealerIdx,
    lastAction: state.lastAction,
    players: state.players,
    winner: state.winner,
    handResult: state.handResult,
    variant: state.variant,
    // Stud's up cards are public by the rules of the game, so they are the one
    // thing published from `hands` before showdown. Down cards are sent as null
    // rather than omitted, so the table can draw a face-down card in the right
    // position without ever being told what it is.
    studUpCards: studUpCardsFor(state),
  };
}

function studUpCardsFor(state) {
  const config = getPokerVariantConfig(state.variant);
  if (!config.usesStudCards || !state.hands) return undefined;
  return Object.fromEntries(
    Object.entries(state.hands).map(([pid, hand]) => [
      pid,
      redactStudHand(hand || [], state.variant),
    ]),
  );
}

// ─── Five Card Draw ───────────────────────────────────────────────────────────

// Players still in the hand each discard once, in dealer order, and are dealt
// back up to a full hand. Then a second betting round runs and the hand ends.

function seatsStillPlaying(state) {
  const n = state.players.length;
  const seats = [];
  for (let j = 1; j <= n; j += 1) {
    const idx = (state.dealerIdx + j) % n;
    const ps = state.playerStates[String(state.players[idx].id)];
    if (!ps.folded && !ps.allIn) seats.push(idx);
  }
  return seats;
}

function startDrawPhase(state) {
  const toAct = seatsStillPlaying(state);
  if (toAct.length === 0) {
    return startPostDrawBetting({ ...state, drawDone: true });
  }
  return {
    ...state,
    phase: "draw",
    toAct,
    currentPlayerIndex: toAct[0],
    lastAction: "Draw round — pick cards to swap",
  };
}

function startPostDrawBetting(state) {
  const toAct = seatsStillPlaying(state);
  if (toAct.length === 0) return doShowdown(state);
  // "postdraw" is deliberately not in BETTING_PHASES: when this round ends,
  // advanceBettingRound finds no next phase and goes straight to showdown.
  return {
    ...state,
    phase: "postdraw",
    currentBet: 0,
    minRaise: BIG_BLIND,
    toAct,
    currentPlayerIndex: toAct[0],
  };
}

function doDraw(state, discardIndexes = []) {
  const myIdx = state.currentPlayerIndex;
  const player = state.players[myIdx];
  const pid = String(player.id);
  const { hand, deck } = drawReplacementCards(
    state.hands[pid] || [],
    discardIndexes,
    state.deck,
  );
  const swapped = discardIndexes.length;
  const newToAct = removeToAct(state.toAct, myIdx);
  const next = {
    ...state,
    hands: { ...state.hands, [pid]: hand },
    deck,
    toAct: newToAct,
    lastAction:
      swapped === 0
        ? `${player.name} stands pat`
        : `${player.name} draws ${swapped}`,
  };
  if (newToAct.length === 0) {
    return startPostDrawBetting({ ...next, drawDone: true });
  }
  return { ...next, currentPlayerIndex: newToAct[0] };
}

// ─── AI ───────────────────────────────────────────────────────────────────────

function preflopStrength(hole) {
  if (!hole || hole.length < 2) return 0.3;
  const [c1, c2] = hole;
  const v1 = getCardValue(c1) || 2;
  const v2 = getCardValue(c2) || 2;
  if (c1.rank === c2.rank) return v1 >= 10 ? 0.9 : v1 >= 7 ? 0.75 : 0.55;
  const hi = Math.max(v1, v2);
  const lo = Math.min(v1, v2);
  let score = 0.1;
  if (hi >= 14) score += 0.35;
  else if (hi >= 13) score += 0.25;
  else if (hi >= 12) score += 0.15;
  if (lo >= 11) score += 0.15;
  if (c1.suit === c2.suit) score += 0.1;
  if (hi - lo <= 2) score += 0.1;
  return Math.min(score, 0.85);
}

function pokerAIAction(state, pid, difficulty) {
  const ps = state.playerStates[pid];
  const hole = state.hands[pid] || [];
  if (state.phase === "draw") {
    return doDraw(state, chooseFiveCardDrawDiscards(hole, difficulty));
  }
  const community = state.communityCards || [];
  const toCall = state.currentBet - ps.bet;
  // Returns null until there are five cards to read, which is what keeps
  // Hold'em's preflop on preflopStrength. Draw and Stud have a full hand from
  // the start and so get a real reading immediately.
  const evaluated = evaluatePokerVariantHand({
    variant: state.variant,
    holeCards: hole,
    communityCards: community,
  });
  const handRank = evaluated ? evaluated.category : null;
  const strength =
    handRank !== null ? Math.max(0, handRank / 8) : preflopStrength(hole);

  if (difficulty === "easy") {
    if (toCall <= 0) return doCheck(state);
    if (toCall > ps.chips * 0.8) return doFold(state);
    if (Math.random() < 0.1 && ps.chips > toCall + state.minRaise)
      return doRaise(state, state.minRaise);
    return doCall(state);
  }

  if (difficulty === "medium") {
    if (toCall <= 0) {
      if (strength > 0.5 && Math.random() < 0.4 && ps.chips > state.minRaise)
        return doRaise(state, state.minRaise * 2);
      return doCheck(state);
    }
    const priceToCall = toCall / Math.max(state.pot + toCall, 1);
    if (strength < 0.2) return doFold(state);
    if (strength < 0.4 && priceToCall > 0.3) return doFold(state);
    if (
      strength > 0.6 &&
      Math.random() < 0.5 &&
      ps.chips > toCall + state.minRaise
    )
      return doRaise(state, state.minRaise * 2);
    return doCall(state);
  }

  // Hard
  if (toCall <= 0) {
    if (strength > 0.55 && Math.random() < 0.5 && ps.chips > state.minRaise)
      return doRaise(state, state.minRaise * 3);
    const isDryBoard =
      community.length >= 3 &&
      new Set(community.map((c) => c.rank)).size === community.length;
    if (isDryBoard && Math.random() < 0.08 && ps.chips > state.minRaise)
      return doRaise(state, state.minRaise);
    return doCheck(state);
  }
  const priceToCall = toCall / Math.max(state.pot + toCall, 1);
  if (strength < 0.25) return doFold(state);
  if (strength < 0.45 && priceToCall > 0.25) return doFold(state);
  if (
    strength > 0.65 &&
    Math.random() < 0.6 &&
    ps.chips > toCall + state.minRaise
  ) {
    return doRaise(state, Math.min(state.minRaise * 3, ps.chips - toCall));
  }
  return doCall(state);
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function PokerGameScreen({ navigation, route }) {
  const {
    role,
    myName,
    players: initialPlayers,
    difficulty = "medium",
    variant,
  } = route.params;
  const variantConfig = getPokerVariantConfig(variant);
  const isSinglePlayer = role === "singleplayer";
  const isHost = role === "host" || isSinglePlayer;
  const { avatarById, handleHostMessage, handleClientMessage } =
    useMultiplayerAvatars({ isHost, players: initialPlayers });
  // Everyone starts with the same chip stack; wagering happens in-game.
  const startingChips = STARTING_CHIPS;
  const saveKey =
    isSinglePlayer && variant ? `@cardnight:save:poker:${variant}` : null;

  const [gameState, setGameState] = useState(null);
  const [myHand, setMyHand] = useState([]);
  const [tournamentWinner, setTournamentWinner] = useState(null);
  const [tournamentCoins, setTournamentCoins] = useState(0);
  const [tableId, setTableId] = useState(getPokerTableId());
  const [showTablePicker, setShowTablePicker] = useState(false);
  // Indexes of my own cards marked for the Five Card Draw swap.
  const [discardSel, setDiscardSel] = useState([]);
  const fullRef = useRef(null);
  const dealerRef = useRef(0);
  const chipsRef = useRef(null);
  const coinRewardedRef = useRef(false);
  const aiTimerRef = useRef(null);
  const hasMountedRef = useRef(false);
  const lastSaveRef = useRef(0); // BUG-4: auto-save throttle (once / 3s)
  const handReadyTimerRef = useRef(null); // ACC-2: guaranteed hand re-reveal timer
  const reduceMotionRef = useRef(false);
  // ACC-2: hide the hand from screen readers ONLY during the fresh-deal
  // animation, then re-reveal. Defaults to true (always accessible) so a
  // missed re-reveal can never permanently hide the hand — fail-safe.
  const [handReady, setHandReady] = useState(true);

  // Cache the reduced-motion preference so the ACC-2 hand-hide is skipped
  // when there's no deal animation to wait for (CLAUDE.md §2.4).
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (mounted) reduceMotionRef.current = v;
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (v) => {
        reduceMotionRef.current = v;
      },
    );
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  // Keep the table palette in sync (loaded at app start; may change via the
  // in-game Table Theme picker).
  useEffect(() => {
    setTableId(getPokerTableId());
    return subscribePokerTable((id) => setTableId(id));
  }, []);
  const pal = POKER_TABLES.find((t) => t.id === tableId) ?? POKER_TABLES[0];

  function applyState(next) {
    fullRef.current = next;
    dealerRef.current = next.dealerIdx;
    chipsRef.current = Object.fromEntries(
      next.players.map((p) => [
        String(p.id),
        next.playerStates[String(p.id)].chips,
      ]),
    );
    setMyHand(next.hands["host"] ?? []);
    setGameState(toPublic(next));
    if (!isSinglePlayer) {
      broadcastToClients({ type: "GAME_STATE", ...toPublic(next) });
      next.players.forEach((p) => {
        if (p.id !== "host") {
          sendToClient(p.id, {
            type: "PRIVATE_HAND",
            hand: next.hands[String(p.id)] ?? [],
          });
        }
      });
    }
    scheduleAI(next);
  }

  function scheduleAI(state) {
    if (!isHost || state.phase === "showdown") return;
    const currentP = state.players[state.currentPlayerIndex];
    if (!currentP?.isAI) return;
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    aiTimerRef.current = setTimeout(() => {
      const s = fullRef.current;
      if (!s || s.phase === "showdown") return;
      const cp = s.players[s.currentPlayerIndex];
      if (!cp?.isAI) return;
      const pid = String(cp.id);
      try {
        const next = pokerAIAction(s, pid, difficulty);
        if (next !== s) {
          applyState(next);
        }
      } catch (err) {}
    }, AI_MOVE_DELAY_MS);
  }

  useEffect(() => {
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    };
  }, []);

  // Auto-save after each state change in single-player.
  useEffect(() => {
    if (!saveKey || !fullRef.current) return;
    if (tournamentWinner !== null) {
      clearGame(saveKey);
      return;
    }
    // BUG-4: throttle to once / 3s.
    const now = Date.now();
    if (now - lastSaveRef.current < 3000) return;
    lastSaveRef.current = now;
    saveGame(saveKey, { fullState: fullRef.current });
  }, [gameState, tournamentWinner]);

  useEffect(() => {
    if (!isHost) return;

    async function init() {
      if (saveKey && route?.params?.resumeFromSave) {
        const saved = await loadGame(saveKey);
        if (saved?.fullState) {
          applyState(saved.fullState);
          // UX-3: enable the deal animation on the NEXT tick so the RESTORED
          // hand appears instantly (no replayed deal); cards drawn later still
          // animate normally.
          setTimeout(() => {
            hasMountedRef.current = true;
          }, 0);
          return;
        }
      }
      hasMountedRef.current = true;
      // ACC-2: hide the hand from screen readers while the staggered deal
      // animates in, then guarantee a re-reveal.
      // Skip entirely when reduce-motion is on — no animation means no wait.
      if (!reduceMotionRef.current) {
        setHandReady(false);
        if (handReadyTimerRef.current) clearTimeout(handReadyTimerRef.current);
        handReadyTimerRef.current = setTimeout(() => setHandReady(true), 1400);
      }
      playSound("card_deal");
      applyState(initDeal(initialPlayers, 0, null, startingChips, variant));
    }
    init();

    if (!isSinglePlayer) {
      setServerListeners({
        onMessage: (msg, clientId) => {
          if (handleHostMessage(msg, clientId)) return;
          const state = fullRef.current;
          if (!state || msg.type !== "ACTION") return;
          if (state.phase === "showdown" && msg.action === "nextHand") {
            const activePlayers = state.players.filter(
              (p) => chipsRef.current[String(p.id)] > 0,
            );
            if (activePlayers.length < 2) return;
            const newDealer = (dealerRef.current + 1) % activePlayers.length;
            applyState(
              initDeal(
                activePlayers,
                newDealer,
                chipsRef.current,
                startingChips,
                variant,
              ),
            );
            return;
          }
          if (
            // String-compare both sides: local mode assigns numeric client ids,
            // online mode uses string uids. They never mix today, so === works,
            // but this matches the Rummy handler and removes the trap.
            state.players.findIndex(
              (p) => String(p.id) === String(clientId),
            ) !== state.currentPlayerIndex
          )
            return;
          if (state.phase === "showdown") return;
          const pid = String(clientId);
          let next = state;
          if (msg.action === "fold") next = doFold(state);
          if (msg.action === "check") next = doCheck(state);
          if (msg.action === "call") next = doCall(state);
          if (msg.action === "raise") next = doRaise(state, msg.amount);
          if (msg.action === "draw") next = doDraw(state, msg.discards || []);
          if (next !== state) applyState(next);
        },
      });
    }

    return () => {
      if (handReadyTimerRef.current) clearTimeout(handReadyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isHost) return;
    setClientListeners({
      onMessage: (msg) => {
        if (handleClientMessage(msg)) return;
        if (msg.type === "GAME_STATE") setGameState(msg);
        if (msg.type === "PRIVATE_HAND") setMyHand(msg.hand);
      },
      onDisconnected: () =>
        Alert.alert("Disconnected", "Lost connection.", [
          {
            text: "OK",
            onPress: () =>
              navigation.reset({ index: 0, routes: [{ name: "Home" }] }),
          },
        ]),
    });
  }, []);

  // UX-5: Android hardware back confirmation — must be before early returns
  useFocusEffect(
    useCallback(() => {
      const onBack = () => {
        const message = isSinglePlayer
          ? "Your progress will be saved."
          : isHost
            ? "You'll end the game for everyone."
            : "You'll disconnect from the host.";
        Alert.alert("Leave Game?", message, [
          { text: "Stay", style: "cancel" },
          {
            text: "Leave",
            style: isSinglePlayer ? "default" : "destructive",
            onPress: () => {
              if (isSinglePlayer) {
                if (typeof handleSaveAndExit === "function")
                  handleSaveAndExit();
                else navigation.reset({ index: 0, routes: [{ name: "Home" }] });
              } else {
                if (isHost) stopServer();
                else disconnectFromHost();
                navigation.reset({ index: 0, routes: [{ name: "Home" }] });
              }
            },
          },
        ]);
        return true;
      };
      const sub = BackHandler.addEventListener("hardwareBackPress", onBack);
      return () => sub.remove();
    }, [navigation, isSinglePlayer, isHost]),
  );

  function act(action) {
    if (isHost) {
      const state = fullRef.current;
      if (!state) return;
      if (action.action === "nextHand" && state.phase === "showdown") {
        const activePlayers = state.players.filter(
          (p) => chipsRef.current[String(p.id)] > 0,
        );
        const hostChips = chipsRef.current["host"] ?? 0;
        const hostIsOut = isSinglePlayer && hostChips === 0;

        if (activePlayers.length < 2 || hostIsOut) {
          // Tournament over — end immediately if host is eliminated, no need to
          // watch computers play each other out.
          if (isSinglePlayer) {
            const winner = hostIsOut ? null : (activePlayers[0] ?? null);
            setTournamentWinner(winner ?? { id: "__none__", name: "Nobody" });
            if (
              winner &&
              String(winner.id) === "host" &&
              !coinRewardedRef.current
            ) {
              coinRewardedRef.current = true;
              addCoins(POKER_WIN_REWARD).then(() =>
                setTournamentCoins(POKER_WIN_REWARD),
              );
              recordWin("poker");
              hapticWin(); // rising flourish on a tournament win
              playSound("win");
            } else if (hostIsOut && !coinRewardedRef.current) {
              coinRewardedRef.current = true;
              hapticLose(); // thud when you're knocked out
            }
          }
          return;
        }
        const newDealer = (dealerRef.current + 1) % activePlayers.length;
        applyState(
          initDeal(
            activePlayers,
            newDealer,
            chipsRef.current,
            startingChips,
            variant,
          ),
        );
        return;
      }
      if (
        state.players.findIndex((p) => p.id === "host") !==
        state.currentPlayerIndex
      )
        return;
      let next = state;
      if (action.action === "fold") next = doFold(state);
      if (action.action === "check") next = doCheck(state);
      if (action.action === "call") next = doCall(state);
      if (action.action === "raise") next = doRaise(state, action.amount);
      if (action.action === "draw") next = doDraw(state, action.discards || []);
      if (next !== state) applyState(next);
    } else {
      sendToHost({ type: "ACTION", ...action });
    }
  }

  // "Your Turn!" banner — flash when betting action reaches me. Computed above
  // the early returns so the hook runs every render (hooks-order rule).
  const _players = gameState?.players ?? [];
  const _myIndex = _players.findIndex((p) =>
    isHost ? p.id === "host" : p.name === myName,
  );
  const showTurnBanner = useYourTurnBanner(
    !!gameState &&
      _myIndex !== -1 &&
      gameState.currentPlayerIndex === _myIndex &&
      gameState.phase !== "showdown",
    !!gameState,
  );

  if (!gameState) {
    return (
      <View style={[styles.loading, { backgroundColor: pal.rail }]}>
        <Text style={styles.loadingText}>Dealing…</Text>
      </View>
    );
  }

  if (tournamentWinner !== null) {
    const humanWon = String(tournamentWinner.id) === "host";
    return (
      <View style={styles.tournamentOverContainer}>
        <Text style={styles.tournamentOverEmoji}>{humanWon ? "🏆" : "💸"}</Text>
        <Text style={styles.tournamentOverTitle}>
          {humanWon ? "Tournament Won!" : "Tournament Over"}
        </Text>
        {humanWon && tournamentCoins > 0 && (
          <Text style={styles.tournamentCoinsText}>
            +{tournamentCoins} coins added to your wallet!
          </Text>
        )}
        {!humanWon && (
          <Text style={styles.tournamentLostText}>
            You ran out of chips. Visit your Profile to reset your coins.
          </Text>
        )}
        <TouchableOpacity
          style={styles.tournamentHomeBtn}
          onPress={() =>
            navigation.reset({ index: 0, routes: [{ name: "Home" }] })
          }
        >
          <Text style={styles.tournamentHomeBtnText}>Go Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const {
    phase,
    communityCards,
    pot,
    playerStates,
    currentPlayerIndex,
    currentBet,
    minRaise,
    dealerIdx,
    lastAction,
    players,
    handResult,
  } = gameState;
  const myIndex = players.findIndex((p) =>
    isHost ? p.id === "host" : p.name === myName,
  );
  const myPid = String(players[myIndex]?.id ?? "me");
  const myPS = playerStates[myPid] ?? {};
  const isMyTurn = currentPlayerIndex === myIndex && phase !== "showdown";
  // During the draw it is still "my turn", but the choice is which cards to
  // swap rather than how much to bet, so the betting row is replaced.
  const isDrawTurn = isMyTurn && phase === "draw";
  const currentPlayer = players[currentPlayerIndex];
  const canCheck = isMyTurn && myPS.bet >= currentBet;

  // Raise preset amounts
  const myChips = myPS.chips ?? 0;
  const raiseOptions = [
    { label: `+${minRaise}`, amount: minRaise },
    { label: `+${minRaise * 2}`, amount: minRaise * 2 },
    { label: `${pot} (pot)`, amount: Math.max(pot - currentBet, minRaise) },
    { label: "All-In", amount: myChips + (myPS.bet ?? 0) - currentBet },
  ].filter((o) => o.amount > 0 && myChips >= o.amount);

  // At showdown: reveal hands
  const revealedHands = handResult?.hands ?? {};

  function handleQuit() {
    if (isSinglePlayer && saveKey) clearGame(saveKey);
    else if (isHost) stopServer();
    else disconnectFromHost();
    navigation.reset({ index: 0, routes: [{ name: "Home" }] });
  }

  // Restart the tournament in place: same opponents/variant/difficulty, everyone
  // back to the starting stack, a fresh hand dealt immediately (matches how every
  // other game's Restart behaves). Single-player only.
  function handleRestart() {
    if (saveKey) clearGame(saveKey);
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    coinRewardedRef.current = false;
    setTournamentCoins(0);
    setTournamentWinner(null);
    applyState(initDeal(initialPlayers, 0, null, startingChips, variant));
  }

  function handleSaveAndExit() {
    if (!saveKey || !fullRef.current) return;
    saveGame(saveKey, { fullState: fullRef.current });
    navigation.reset({ index: 0, routes: [{ name: "Home" }] });
  }

  const menuItems = [
    ...(isSinglePlayer && saveKey
      ? [{ type: "saveexit", onSaveExit: handleSaveAndExit }]
      : []),
    // Restart re-deals a fresh tournament in place (single-player only).
    ...(isSinglePlayer ? [{ type: "restart", onRestart: handleRestart }] : []),
    { type: "howto", gameId: "poker" },
    { type: "theme" },
    {
      icon: "🎨",
      label: "Table Theme",
      onPress: () => setShowTablePicker(true),
    },
    { type: "divider" },
    { type: "quit", onQuit: handleQuit },
  ];

  return (
    <SafeAreaView style={[styles.screenRoot, { backgroundColor: pal.rail }]}>
      <GameHeader
        gameId="poker"
        title="Poker"
        leftInfo={
          <View style={styles.headerInfoRow}>
            <Text style={styles.headerVariant}>
              {/* `variant` is the config key ("texasHoldem"), not something to
                  show a player — printing it raw put "texasHoldem" in the
                  header. The sensible-looking fallback hid it in review. */}
              {POKER_VARIANTS[variant]?.label ?? "Texas Hold'em"}
            </Text>
            <Text style={styles.headerBlinds}>
              {POKER_VARIANTS[variant]?.ante
                ? `Ante ${POKER_VARIANTS[variant].ante} · Bring-in ${POKER_VARIANTS[variant].bringIn}`
                : `Blinds ${SMALL_BLIND}/${BIG_BLIND}`}
            </Text>
          </View>
        }
        menuItems={menuItems}
      />
      <View
        style={[
          styles.felt,
          { backgroundColor: pal.felt, borderColor: pal.feltBorder },
        ]}
      >
        {/* Opponents seated across the top */}
        <View style={styles.seatsRow}>
          {players.map((p, idx) => {
            if (idx === myIndex) return null;
            const pid = String(p.id);
            const ps = playerStates[pid] ?? {};
            const isCurrent =
              idx === currentPlayerIndex && phase !== "showdown";
            const isWinner = handResult?.winners?.some(
              (w) => String(w.id) === pid,
            );
            const showCards =
              phase === "showdown" && !ps.folded && revealedHands[pid];
            const handDesc = handResult?.handDescriptions?.[pid];
            return (
              <View
                key={pid}
                style={[
                  styles.seat,
                  { backgroundColor: pal.panel, borderColor: pal.panelBorder },
                  isCurrent && {
                    backgroundColor: pal.accentBg,
                    borderColor: pal.accent,
                  },
                  isWinner && styles.seatWinner,
                  ps.folded && styles.seatFolded,
                ]}
              >
                <ProfileAvatar
                  profile={avatarById[pid]}
                  name={p.name}
                  size={scale(32)}
                  style={{ marginBottom: scale(4) }}
                />
                <Text style={styles.seatName} numberOfLines={1}>
                  {idx === dealerIdx ? "🎩 " : ""}
                  {isWinner ? "🏆 " : ""}
                  {isCurrent ? "▶ " : ""}
                  {p.name}
                </Text>
                <Text style={styles.seatChips}>🪙 {ps.chips ?? 0}</Text>
                {ps.bet > 0 ? (
                  <Text style={styles.seatBet}>bet {ps.bet}</Text>
                ) : null}
                {ps.folded ? (
                  <Text style={styles.seatFold}>FOLDED</Text>
                ) : ps.allIn ? (
                  <Text style={styles.seatAllIn}>ALL-IN</Text>
                ) : null}
                {showCards ? (
                  <>
                    <View style={styles.seatReveal}>
                      {revealedHands[pid].map((c) => (
                        <Card key={c.id} rank={c.rank} suit={c.suit} small />
                      ))}
                    </View>
                    {handDesc ? (
                      <Text style={styles.seatHandDesc} numberOfLines={1}>
                        {handDesc}
                      </Text>
                    ) : null}
                  </>
                ) : variantConfig.usesStudCards &&
                  !ps.folded &&
                  (gameState.studUpCards?.[pid]?.length ?? 0) > 0 ? (
                  // Stud is played on what you can see. Each opponent's up
                  // cards show from the moment they are dealt; their down cards
                  // arrive here as null and are drawn face down.
                  <View style={styles.seatReveal}>
                    {gameState.studUpCards[pid].map((c, cardIndex) =>
                      c ? (
                        <Card key={c.id} rank={c.rank} suit={c.suit} small />
                      ) : (
                        <Card key={`down-${cardIndex}`} faceDown small />
                      ),
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        {/* Center board: pot + community cards + status */}
        <View style={styles.board}>
          <View
            style={[
              styles.potPill,
              { backgroundColor: pal.panel, borderColor: pal.accent },
            ]}
          >
            <Text style={[styles.potLabel, { color: pal.accent }]}>POT</Text>
            <Text style={styles.potValue}>{pot}</Text>
          </View>

          {/* Five Card Draw and Seven Card Stud have no shared board, so the
              row is dropped entirely rather than drawn as empty slots that
              never fill. Placeholder count comes from the variant too. */}
          {variantConfig.usesCommunityCards ? (
            <View style={styles.communityRow}>
              {communityCards.map((c) => (
                <Card
                  key={c.id}
                  rank={c.rank}
                  suit={c.suit}
                  small
                  sizeScale={1.15}
                />
              ))}
              {Array(
                Math.max(
                  0,
                  variantConfig.communityCardCount - communityCards.length,
                ),
              )
                .fill(null)
                .map((_, i) => (
                  <View key={`ph-${i}`} style={styles.cardPlaceholder} />
                ))}
            </View>
          ) : null}

          <Text
            style={[styles.statusLine, { color: pal.text }]}
            numberOfLines={1}
          >
            {phase === "showdown"
              ? handResult?.type === "fold"
                ? `🏆 ${handResult.winnerName} wins (all folded)`
                : `🏆 ${handResult?.winners?.map((w) => w.name).join(" & ")} win!`
              : isMyTurn
                ? "▶ Your turn"
                : `${currentPlayer?.name}'s turn`}
          </Text>
          {lastAction ? (
            <Text style={styles.lastActionLine} numberOfLines={1}>
              {lastAction}
            </Text>
          ) : null}
        </View>

        {/* You: cards + chips + actions */}
        <View style={[styles.youArea, { borderTopColor: pal.panelBorder }]}>
          <View style={styles.youTopRow}>
            <Text style={styles.youName} numberOfLines={1}>
              {dealerIdx === myIndex ? "🎩 " : ""}You
              {myPS.folded ? "  ·  FOLDED" : ""}
            </Text>
            <Text style={styles.youChips}>
              🪙 {myChips}
              {myPS.bet > 0 ? `  ·  bet ${myPS.bet}` : ""}
            </Text>
          </View>

          <View
            style={styles.yourCardsRow}
            accessibilityElementsHidden={!handReady}
            importantForAccessibility={
              handReady ? "auto" : "no-hide-descendants"
            }
          >
            {/* Hold'em's two cards fit at full size; Omaha's four, Draw's five
                and Stud's seven do not. Seven full-size cards need roughly
                538dp of row on a ~411dp screen, so they get clipped at both
                edges unless the size comes down with the count. */}
            {myHand.map((c, index) => {
              const card = (
                <Card
                  key={c.id}
                  rank={c.rank}
                  suit={c.suit}
                  small={myHand.length > 4}
                  sizeScale={
                    myHand.length > 5 ? 1.15 : myHand.length > 4 ? 1.35 : 1
                  }
                  animateDeal={hasMountedRef.current}
                  dealDelay={myHand.length <= 2 ? index * 100 : 0}
                />
              );
              if (!isDrawTurn) return card;
              const selected = discardSel.includes(index);
              return (
                <TouchableOpacity
                  key={c.id}
                  onPress={() =>
                    setDiscardSel((prev) =>
                      prev.includes(index)
                        ? prev.filter((i) => i !== index)
                        : [...prev, index],
                    )
                  }
                  style={selected ? styles.cardMarkedForSwap : null}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${c.rank} of ${c.suit}`}
                  accessibilityHint={
                    selected ? "Tap to keep this card" : "Tap to swap this card"
                  }
                >
                  {card}
                </TouchableOpacity>
              );
            })}
            {phase === "showdown" && handResult?.handDescriptions?.[myPid] ? (
              <Text style={styles.youHandDesc}>
                {handResult.handDescriptions[myPid]}
              </Text>
            ) : null}
          </View>

          {isDrawTurn ? (
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.callBtn]}
                onPress={() => {
                  act({ action: "draw", discards: discardSel });
                  setDiscardSel([]);
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  discardSel.length === 0
                    ? "Stand pat"
                    : `Swap ${discardSel.length} cards`
                }
                accessibilityHint="Trade the cards you marked for new ones"
              >
                <Text style={styles.actionBtnText}>
                  {discardSel.length === 0
                    ? "Stand Pat"
                    : `Swap ${discardSel.length}`}
                </Text>
              </TouchableOpacity>
            </View>
          ) : isMyTurn ? (
            <>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.foldBtn]}
                  onPress={() => act({ action: "fold" })}
                  accessibilityRole="button"
                  accessibilityLabel="Fold"
                  accessibilityHint="Give up your hand and exit this round"
                >
                  <Text style={styles.actionBtnText}>Fold</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.callBtn]}
                  onPress={() => act({ action: canCheck ? "check" : "call" })}
                  accessibilityRole="button"
                  accessibilityLabel={
                    canCheck ? "Check" : `Call ${currentBet - (myPS.bet ?? 0)}`
                  }
                  accessibilityHint={
                    canCheck
                      ? "Stay in without betting more"
                      : "Match the current bet to stay in"
                  }
                >
                  <Text style={styles.actionBtnText}>
                    {canCheck
                      ? "Check"
                      : `Call ${currentBet - (myPS.bet ?? 0)}`}
                  </Text>
                </TouchableOpacity>
              </View>
              {raiseOptions.length > 0 && (
                <View style={styles.raiseRow}>
                  {raiseOptions.map((opt) => (
                    <TouchableOpacity
                      key={opt.label}
                      style={styles.raiseBtn}
                      onPress={() =>
                        act({ action: "raise", amount: opt.amount })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`Raise ${opt.label}`}
                      accessibilityHint="Increase the current bet"
                    >
                      <Text style={styles.raiseBtnText}>Raise</Text>
                      <Text style={styles.raiseBtnAmt}>{opt.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </>
          ) : (
            <Text style={styles.waitText}>
              {phase === "showdown" ? "Round over" : "Waiting…"}
            </Text>
          )}
        </View>
      </View>

      <EndOfRoundModal
        visible={phase === "showdown"}
        title={
          handResult?.type === "fold"
            ? `🏆 ${handResult.winnerName} wins!`
            : `🏆 ${(handResult?.winners ?? []).map((w) => w.name).join(" & ")} win!`
        }
        message=""
        showContinue={isHost}
        showLeave
        onContinue={() => act({ action: "nextHand" })}
        onLeave={handleQuit}
        tableColor={BG}
      />

      <TableThemePicker
        visible={showTablePicker}
        tables={POKER_TABLES}
        currentId={tableId}
        onPick={(id) => {
          setPokerTable(id);
          setTableId(id);
          setShowTablePicker(false);
        }}
        onClose={() => setShowTablePicker(false)}
      />

      <YourTurnBanner visible={showTurnBanner} />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screenRoot: { flex: 1, backgroundColor: BG },
  headerInfoRow: { gap: scale(2) },
  headerVariant: {
    color: "#a4b1c4",
    fontSize: scaleFont(13),
    fontWeight: "700",
  },
  headerBlinds: {
    color: "#b0d4b0",
    fontSize: scaleFont(13),
    fontWeight: "700",
  },
  loading: {
    flex: 1,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: { color: "#fff", fontSize: scaleFont(18) },
  container: {
    flexGrow: 1,
    backgroundColor: BG,
    padding: scale(14),
    paddingBottom: scale(40),
  },

  felt: {
    flex: 1,
    margin: scale(10),
    borderRadius: scale(16),
    borderWidth: 1,
    paddingBottom: scale(4),
  },

  seatsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "flex-start",
    gap: scale(8),
    paddingHorizontal: scale(10),
    paddingTop: scale(8),
  },
  seat: {
    width: scale(98),
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.28)",
    borderRadius: scale(12),
    borderWidth: 1.5,
    borderColor: "transparent",
    paddingVertical: scale(7),
    paddingHorizontal: scale(6),
  },
  seatActive: {
    borderColor: "#ffd700",
    backgroundColor: "rgba(255,215,0,0.12)",
  },
  seatWinner: {
    borderColor: "#4caf50",
    backgroundColor: "rgba(76,175,80,0.16)",
  },
  seatFolded: { opacity: 0.45 },
  seatName: {
    color: "#fff",
    fontSize: scaleFont(12),
    fontWeight: "800",
    maxWidth: scale(92),
    textAlign: "center",
  },
  seatChips: {
    color: "#ffd700",
    fontSize: scaleFont(12),
    fontWeight: "700",
    marginTop: scale(2),
  },
  seatBet: { color: "#cfe0d0", fontSize: scaleFont(11), marginTop: scale(1) },
  seatFold: {
    color: "#e94560",
    fontSize: scaleFont(10),
    fontWeight: "800",
    marginTop: scale(2),
  },
  seatAllIn: {
    color: "#ff9800",
    fontSize: scaleFont(10),
    fontWeight: "800",
    marginTop: scale(2),
  },
  seatReveal: { flexDirection: "row", gap: scale(3), marginTop: scale(5) },
  seatHandDesc: {
    color: "#ffd700",
    fontSize: scaleFont(10),
    fontWeight: "700",
    maxWidth: scale(92),
    textAlign: "center",
    marginTop: scale(2),
  },

  board: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: scale(12),
    paddingHorizontal: scale(12),
  },
  potPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: scale(8),
    backgroundColor: "rgba(0,0,0,0.38)",
    borderRadius: scale(999),
    borderWidth: 1,
    borderColor: "rgba(255,215,0,0.45)",
    paddingVertical: scale(6),
    paddingHorizontal: scale(18),
  },
  potLabel: {
    color: "#ffd700",
    fontSize: scaleFont(12),
    fontWeight: "800",
    letterSpacing: scale(1.5),
  },
  potValue: { color: "#fff", fontSize: scaleFont(20), fontWeight: "900" },
  communityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  cardPlaceholder: {
    width: scale(48),
    height: scale(68),
    marginHorizontal: scale(2),
    backgroundColor: "rgba(0,0,0,0.22)",
    borderRadius: scale(6),
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    borderStyle: "dashed",
  },
  statusLine: {
    color: "#fff",
    fontSize: scaleFont(14),
    fontWeight: "700",
    textAlign: "center",
  },
  lastActionLine: {
    color: "#cfd8e3",
    fontSize: scaleFont(12),
    textAlign: "center",
  },

  youArea: {
    paddingHorizontal: scale(14),
    paddingTop: scale(8),
    gap: scale(8),
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.08)",
  },
  youTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  youName: {
    color: "#fff",
    fontSize: scaleFont(14),
    fontWeight: "800",
    flexShrink: 1,
  },
  youChips: { color: "#ffd700", fontSize: scaleFont(14), fontWeight: "800" },
  yourCardsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: scale(6),
  },
  cardMarkedForSwap: {
    opacity: 0.45,
    borderRadius: scale(8),
    borderWidth: 2,
    borderColor: "#ffd700",
  },
  youHandDesc: {
    color: "#ffd700",
    fontSize: scaleFont(13),
    fontWeight: "700",
    marginLeft: scale(8),
  },

  actionRow: { flexDirection: "row", gap: scale(10), marginBottom: scale(8) },
  actionBtn: {
    flex: 1,
    paddingVertical: scale(14),
    borderRadius: scale(10),
    alignItems: "center",
  },
  foldBtn: { backgroundColor: "#555" },
  callBtn: { backgroundColor: "#2980b9" },
  actionBtnText: { color: "#fff", fontSize: scaleFont(16), fontWeight: "bold" },

  raiseRow: {
    flexDirection: "row",
    gap: scale(8),
    marginBottom: scale(10),
    flexWrap: "wrap",
  },
  raiseBtn: {
    flex: 1,
    minWidth: scale(70),
    backgroundColor: "#e94560",
    borderRadius: scale(8),
    paddingVertical: scale(10),
    alignItems: "center",
  },
  raiseBtnText: { color: "#fff", fontSize: scaleFont(12) },
  raiseBtnAmt: { color: "#fff", fontSize: scaleFont(14), fontWeight: "bold" },

  waitText: {
    color: "#aaa",
    textAlign: "center",
    fontSize: scaleFont(14),
    marginTop: scale(8),
  },

  tournamentOverContainer: {
    flex: 1,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
    padding: scale(32),
  },
  tournamentOverEmoji: { fontSize: scaleFont(64), marginBottom: scale(12) },
  tournamentOverTitle: {
    color: "#fff",
    fontSize: scaleFont(30),
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: scale(16),
  },
  tournamentCoinsText: {
    color: "#ffd700",
    fontSize: scaleFont(18),
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: scale(24),
  },
  tournamentLostText: {
    color: "#c4c4d4",
    fontSize: scaleFont(15),
    textAlign: "center",
    lineHeight: scale(22),
    marginBottom: scale(24),
  },
  tournamentHomeBtn: {
    backgroundColor: "#e94560",
    borderRadius: scale(12),
    paddingVertical: scale(16),
    paddingHorizontal: scale(40),
    alignItems: "center",
  },
  tournamentHomeBtnText: {
    color: "#fff",
    fontSize: scaleFont(18),
    fontWeight: "bold",
  },
});
