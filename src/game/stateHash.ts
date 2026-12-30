import { gameReducer } from './reducer';
import { deriveDiceFromSecrets, sha256Hex } from './rng';
import type { ActionEnvelope, GameState, RollProof } from './types';

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const v = record[key];
      if (v !== undefined) {
        sorted[key] = sortKeysDeep(v);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Extracts only the canonical mutable gameplay fields in a fixed key order,
 * excluding wall-clock timestamps (turnDeadline, endsAt, createdAt, timestamp)
 * and non-gameplay UI fields (eventLog, avatarDataUrl, connectionStatus).
 */
export function canonicalizeGameState(state: GameState): Record<string, unknown> {
  return {
    roomId: state.roomId,
    phase: state.phase,
    turnOrder: [...state.turnOrder],
    activePlayerIndex: state.activePlayerIndex,
    turnNumber: state.turnNumber,
    doublesStreak: state.doublesStreak,
    hasRolledThisTurn: state.hasRolledThisTurn,
    canRollAgain: state.canRollAgain,
    lastDice: state.lastDice ? [state.lastDice[0], state.lastDice[1]] : null,
    cashbackPot: state.cashbackPot,
    houseRules: sortKeysDeep(state.houseRules),
    marketNewsDeck: [...state.marketNewsDeck],
    bankStatementDeck: [...state.bankStatementDeck],
    pendingTrades: state.pendingTrades.map((t) => ({
      id: t.id,
      fromPlayerId: t.fromPlayerId,
      toPlayerId: t.toPlayerId,
      offerCash: t.offerCash,
      offerSpaces: [...t.offerSpaces],
      offerWaivers: t.offerWaivers,
      requestCash: t.requestCash,
      requestSpaces: [...t.requestSpaces],
      requestWaivers: t.requestWaivers,
      status: t.status,
    })),
    debt: state.debt
      ? {
          debtorId: state.debt.debtorId,
          creditorId: state.debt.creditorId,
          amount: state.debt.amount,
          reason: state.debt.reason,
          poolToCashback: Boolean(state.debt.poolToCashback),
        }
      : null,
    activeAuction: state.activeAuction
      ? {
          spaceIndex: state.activeAuction.spaceIndex,
          startingBid: state.activeAuction.startingBid,
          highestBid: state.activeAuction.highestBid,
          highestBidderId: state.activeAuction.highestBidderId,
          passedPlayerIds: [...state.activeAuction.passedPlayerIds],
          bidCount: state.activeAuction.bidCount,
          lastBidSeq: state.activeAuction.lastBidSeq,
        }
      : null,
    pendingBuySpaceIndex: state.pendingBuySpaceIndex,
    pendingCasinoPlayerId: state.pendingCasinoPlayerId ?? null,
    buildsThisTurn: state.buildsThisTurn,
    winnerId: state.winnerId,
    rngSeed: state.rngSeed,
    disconnectPolicies: sortKeysDeep(state.disconnectPolicies ?? {}),
    activeDisconnectVote: state.activeDisconnectVote
      ? {
          targetPlayerId: state.activeDisconnectVote.targetPlayerId,
          proposedPolicy: state.activeDisconnectVote.proposedPolicy,
          startedByPlayerId: state.activeDisconnectVote.startedByPlayerId,
          votes: sortKeysDeep(state.activeDisconnectVote.votes),
          eligibleVoterIds: [...state.activeDisconnectVote.eligibleVoterIds],
        }
      : null,
    players: [...state.players]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => ({
        id: p.id,
        cash: p.cash,
        position: p.position,
        inTaxAudit: p.inTaxAudit,
        auditTurns: p.auditTurns,
        waiverCards: p.waiverCards,
        bankrupt: p.bankrupt,
      })),
    spaces: state.spaces.map((s) => ({
      index: s.index,
      ownerId: s.ownerId,
      level: s.level,
      mortgaged: s.mortgaged,
      mortgageTurnsLeft: s.mortgageTurnsLeft,
    })),
  };
}

/** Computes a deterministic SHA-256 hex digest of the canonical gameplay state. */
export async function computeStateHash(state: GameState): Promise<string> {
  const canonical = canonicalizeGameState(state);
  return sha256Hex(JSON.stringify(canonical));
}

/** Verifies a Commit-Reveal dice proof against the reported dice values and animSeed. */
export async function verifyRollProof(
  proof: RollProof,
  die1: number,
  die2: number,
  animSeed?: number
): Promise<{ ok: boolean; reason?: string }> {
  if (
    !proof ||
    typeof proof.commits !== 'object' ||
    typeof proof.reveals !== 'object' ||
    proof.commits === null ||
    proof.reveals === null
  ) {
    return { ok: false, reason: 'Missing commit-reveal proof structure' };
  }

  const revealEntries = Object.entries(proof.reveals);
  if (revealEntries.length === 0) {
    return { ok: false, reason: 'Empty commit-reveal secrets' };
  }

  for (const [playerId, secret] of revealEntries) {
    const committedHash = proof.commits[playerId];
    if (!committedHash || typeof secret !== 'string' || !secret) {
      return { ok: false, reason: `Missing commit hash for ${playerId}` };
    }
    const actualHash = await sha256Hex(secret);
    if (actualHash !== committedHash) {
      return { ok: false, reason: `Secret hash mismatch for ${playerId}` };
    }
  }

  const derived = await deriveDiceFromSecrets(revealEntries.map(([, s]) => s));
  if (derived.die1 !== die1 || derived.die2 !== die2) {
    return {
      ok: false,
      reason: `Dice mismatch: proof yields (${derived.die1},${derived.die2}), got (${die1},${die2})`,
    };
  }
  if (animSeed !== undefined && derived.animSeed !== animSeed) {
    return {
      ok: false,
      reason: `Animation seed mismatch: expected ${derived.animSeed}, got ${animSeed}`,
    };
  }

  return { ok: true };
}

export interface ReplayVerificationResult {
  ok: boolean;
  finalState: GameState;
  finalHash: string;
  reason?: string;
  failedAtIndex?: number;
}

/**
 * Replays an action log sequentially from `initialState` through `gameReducer`,
 * verifying each envelope's `prevHash`, `nextHash`, and any attached dice `proof`.
 */
export async function replayAndVerifyLog(
  initialState: GameState,
  actionLog: ActionEnvelope[],
  expectedFinalHash?: string
): Promise<ReplayVerificationResult> {
  let state = initialState;
  let currentHash = await computeStateHash(state);

  for (let i = 0; i < actionLog.length; i++) {
    const env = actionLog[i];
    if (!env || !env.action) {
      return {
        ok: false,
        finalState: state,
        finalHash: currentHash,
        reason: `Malformed action envelope at index ${i}`,
        failedAtIndex: i,
      };
    }

    if (env.prevHash !== currentHash) {
      return {
        ok: false,
        finalState: state,
        finalHash: currentHash,
        reason: `prevHash mismatch at step ${i} (${env.action.type})`,
        failedAtIndex: i,
      };
    }

    if (env.action.type === 'ROLL_RESULT' && env.action.proof) {
      const proofCheck = await verifyRollProof(
        env.action.proof,
        env.action.die1,
        env.action.die2,
        env.action.animSeed
      );
      if (!proofCheck.ok) {
        return {
          ok: false,
          finalState: state,
          finalHash: currentHash,
          reason: `Invalid dice proof at step ${i}: ${proofCheck.reason}`,
          failedAtIndex: i,
        };
      }
    }

    const res = gameReducer(state, env.action);
    if (res.error) {
      return {
        ok: false,
        finalState: state,
        finalHash: currentHash,
        reason: `Reducer rejected step ${i} (${env.action.type}): ${res.error}`,
        failedAtIndex: i,
      };
    }

    const nextHash = await computeStateHash(res.state);
    if (nextHash !== env.nextHash) {
      return {
        ok: false,
        finalState: state,
        finalHash: currentHash,
        reason: `nextHash mismatch at step ${i} (${env.action.type})`,
        failedAtIndex: i,
      };
    }

    state = res.state;
    currentHash = nextHash;
  }

  if (expectedFinalHash && currentHash !== expectedFinalHash) {
    return {
      ok: false,
      finalState: state,
      finalHash: currentHash,
      reason: 'Final state hash mismatch',
    };
  }

  return {
    ok: true,
    finalState: state,
    finalHash: currentHash,
  };
}

export interface SyncCandidate {
  state: GameState;
  stateHash?: string;
  baseState?: GameState;
  actionLog?: ActionEnvelope[];
  fromPeerId: string;
}

export interface MajoritySyncDecision {
  chosenState: GameState | null;
  chosenHash: string;
  rejectedPeers: Array<{ peerId: string; reason: string }>;
}

/**
 * Selects a verified majority state from `localState` + remote `candidates`.
 * - Includes `localState` in the vote tally so 1 cheater cannot overwrite 1 honest peer in 2P.
 * - Verifies `actionLog` via `replayAndVerifyLog` when provided; rejects tampered candidates.
 */
export async function selectVerifiedMajorityState(
  localState: GameState,
  candidates: SyncCandidate[],
  expectedBaseHash?: string
): Promise<MajoritySyncDecision> {
  const localHash = await computeStateHash(localState);
  const rejectedPeers: Array<{ peerId: string; reason: string }> = [];

  type Bucket = {
    hash: string;
    count: number;
    state: GameState;
    verifiedByReplay: boolean;
  };
  const buckets = new Map<string, Bucket>();
  buckets.set(localHash, {
    hash: localHash,
    count: 1,
    state: localState,
    verifiedByReplay: true,
  });

  for (const cand of candidates) {
    if (!cand?.state || typeof cand.state.stateVersion !== 'number') continue;
    const computedHash = await computeStateHash(cand.state);
    if (cand.stateHash && cand.stateHash !== computedHash) {
      rejectedPeers.push({ peerId: cand.fromPeerId, reason: 'Snapshot stateHash mismatch' });
      continue;
    }

    let verifiedByReplay = false;
    if (cand.baseState && Array.isArray(cand.actionLog)) {
      if (expectedBaseHash) {
        const candBaseHash = await computeStateHash(cand.baseState);
        if (candBaseHash !== expectedBaseHash) {
          rejectedPeers.push({ peerId: cand.fromPeerId, reason: 'Base state hash mismatch' });
          continue;
        }
      }
      const replay = await replayAndVerifyLog(cand.baseState, cand.actionLog, computedHash);
      if (!replay.ok) {
        rejectedPeers.push({
          peerId: cand.fromPeerId,
          reason: replay.reason ?? 'Replay verification failed',
        });
        continue;
      }
      verifiedByReplay = true;
    }

    const existing = buckets.get(computedHash);
    if (existing) {
      existing.count += 1;
      if (verifiedByReplay) existing.verifiedByReplay = true;
    } else {
      buckets.set(computedHash, {
        hash: computedHash,
        count: 1,
        state: cand.state,
        verifiedByReplay,
      });
    }
  }

  let best = buckets.get(localHash)!;
  for (const bucket of buckets.values()) {
    if (bucket.hash === localHash) continue;
    if (bucket.count > best.count) {
      best = bucket;
    } else if (
      bucket.count === best.count &&
      bucket.verifiedByReplay &&
      bucket.state.stateVersion > best.state.stateVersion
    ) {
      best = bucket;
    }
  }

  return {
    chosenState: best.hash !== localHash ? best.state : null,
    chosenHash: best.hash,
    rejectedPeers,
  };
}
