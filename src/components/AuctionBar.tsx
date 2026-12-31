import { useEffect, useState } from 'react';
import { formatMoney, getAuctionDurationSec } from '../game/rules';
import type { GameState } from '../game/types';
import { BrandLogo } from './BrandLogo';

interface AuctionBarProps {
  state: GameState;
  actingPlayerId: string;
  onBid: (playerId: string, amount: number) => void;
  onPass: (playerId: string) => void;
  onExpire: () => void;
}

export function AuctionBar({ state, actingPlayerId, onBid, onPass, onExpire }: AuctionBarProps) {
  const auction = state.activeAuction;
  const isLocal = state.mode === 'local';
  const [now, setNow] = useState(Date.now());
  const [localTurnCursor, setLocalTurnCursor] = useState(0);

  // Reset round-robin cursor when a brand-new auction starts
  useEffect(() => {
    if (!auction) return;
    const startIdx = state.turnOrder.indexOf(actingPlayerId);
    setLocalTurnCursor(startIdx >= 0 ? startIdx : 0);
  }, [auction?.spaceIndex, isLocal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time countdown timer only for network modes (P2P / Cloud); local pass-and-play is turn-based
  useEffect(() => {
    if (!auction || isLocal) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= auction.endsAt) {
        onExpire();
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [auction, isLocal, onExpire]);

  if (!auction) return null;

  const space = state.spaces[auction.spaceIndex];
  const leader = auction.highestBidderId
    ? state.players.find((p) => p.id === auction.highestBidderId)
    : null;
  const secondsLeft = Math.max(0, Math.ceil((auction.endsAt - now) / 1000));

  // Eligible human bidders in turnOrder who haven't passed and aren't currently leading
  const orderedPlayers = state.turnOrder
    .map((id) => state.players.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p && !p.bankrupt));

  const eligibleLocalHumans = isLocal
    ? orderedPlayers.filter(
        (p) =>
          !p.isBot &&
          !auction.passedPlayerIds.includes(p.id) &&
          auction.highestBidderId !== p.id
      )
    : [];

  // Pick the next eligible human at or after localTurnCursor (never falls back to a bot!)
  const nextLocalHuman = (() => {
    if (!isLocal || eligibleLocalHumans.length === 0) return null;
    for (let offset = 0; offset < orderedPlayers.length; offset++) {
      const candidate = orderedPlayers[(localTurnCursor + offset) % orderedPlayers.length];
      if (eligibleLocalHumans.some((h) => h.id === candidate.id)) {
        return candidate;
      }
    }
    return eligibleLocalHumans[0];
  })();

  const bidder = isLocal
    ? nextLocalHuman
    : state.players.find((p) => p.id === actingPlayerId) ?? null;
  const bidderId = bidder?.id ?? actingPlayerId;

  const advanceLocalCursor = (fromPlayerId: string) => {
    if (!isLocal) return;
    const idx = orderedPlayers.findIndex((p) => p.id === fromPlayerId);
    if (idx >= 0) {
      setLocalTurnCursor((idx + 1) % orderedPlayers.length);
    }
  };

  const handleBidClick = (amt: number) => {
    if (!bidder) return;
    onBid(bidder.id, amt);
    advanceLocalCursor(bidder.id);
  };

  const handlePassClick = () => {
    if (!bidder) return;
    onPass(bidder.id);
    advanceLocalCursor(bidder.id);
  };

  const startBid = auction.startingBid ?? 100;
  const minBid = auction.highestBid > 0 ? auction.highestBid + 100 : startBid;
  const quickBids =
    auction.highestBid > 0
      ? [minBid, auction.highestBid + 500, auction.highestBid + 1000, auction.highestBid + 2000]
      : [startBid, startBid + 400, startBid + 900];

  const totalDurationSec = getAuctionDurationSec(state);
  const progressPct = isLocal
    ? 100
    : Math.max(0, Math.min(100, ((auction.endsAt - now) / (totalDurationSec * 1000)) * 100));

  // Keyboard shortcuts during local turn-based auctions: P = Pass, 1-4 = Quick Bid
  useEffect(() => {
    if (!isLocal || !bidder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing) return;
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        handlePassClick();
      } else if (e.key >= '1' && e.key <= String(quickBids.length)) {
        const amt = quickBids[Number(e.key) - 1];
        if (amt !== undefined && bidder.cash >= amt) {
          e.preventDefault();
          handleBidClick(amt);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="vp-bar-in fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-20 left-1/2 -translate-x-1/2 z-30 w-[min(680px,95vw)] max-h-[42dvh] md:max-h-none overflow-y-auto rounded-xl bg-[#151920]/96 border border-[#D4A14A]/70 shadow-2xl px-3.5 md:px-4 py-3 text-[#F2F4F7] pointer-events-auto">
      {!isLocal && (
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#262B35]">
          <div
            className={`h-full transition-all duration-200 ${
              secondsLeft <= 5 ? 'bg-[#EF4444]' : 'bg-[#D4A14A]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 pt-0.5 border-b border-[#2D333D]">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo spaceIndex={space.index} size={26} />
          <div className="min-w-0">
            <div className="font-display font-bold text-sm truncate">
              Live Auction: {space.name}
            </div>
            <div className="text-[10px] text-[#9DA5B4] font-mono tabular-nums">
              List {formatMoney(space.price)} · Start {formatMoney(startBid)} ({state.houseRules.auctionStartPercent ?? 10}%)
              {isLocal ? ' · Turn-based' : ` · ${totalDurationSec}s limit`}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
          <span className="text-[#D4A14A] font-bold">
            High: {auction.highestBid > 0 ? `${formatMoney(auction.highestBid)} (${leader?.name})` : 'No bids'}
          </span>
          {!isLocal && (
            <span
              className={`px-2 py-0.5 rounded font-bold ${
                secondsLeft <= 5
                  ? 'bg-[#7F1D1D] text-[#FCA5A5]'
                  : 'bg-[#262B35] text-[#F2F4F7]'
              }`}
            >
              {secondsLeft}s
            </span>
          )}
        </div>
      </div>

      {/* Bidder status chips */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2">
        {orderedPlayers.map((p) => {
          const passed = auction.passedPlayerIds.includes(p.id);
          const isLeader = auction.highestBidderId === p.id;
          const isUpNext = isLocal && bidder?.id === p.id;
          return (
            <span
              key={p.id}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                isUpNext
                  ? 'bg-[#3B82F6]/20 border-[#60A5FA] text-[#DBEAFE]'
                  : isLeader
                    ? 'bg-[#D4A14A]/20 border-[#D4A14A] text-[#FDE68A]'
                    : passed
                      ? 'bg-[#181C24] border-[#262C37] text-[#64748B] line-through'
                      : 'bg-[#1D222C] border-[#2D333D] text-[#CBD5E1]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: passed ? '#475569' : p.accentColor }}
              />
              <span>{p.name}</span>
              {isUpNext && <span className="text-[9px] uppercase text-[#93C5FD]">· Turn</span>}
            </span>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
        {isLocal ? (
          bidder ? (
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: bidder.accentColor }}
              />
              <span className="font-semibold text-[#F2F4F7] truncate">
                {bidder.name}&apos;s bid
              </span>
              <span className="font-mono text-[#9DA5B4] tabular-nums">
                ({formatMoney(bidder.cash)})
              </span>
            </div>
          ) : (
            <span className="text-xs font-mono text-[#9DA5B4]">
              Waiting for bots to finish bidding…
            </span>
          )
        ) : (
          <span className="text-xs text-[#9DA5B4]">
            Your cash: <strong className="font-mono text-[#F2F4F7] tabular-nums">{formatMoney(bidder?.cash ?? 0)}</strong>
          </span>
        )}

        {(!isLocal || bidder) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {quickBids.map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={!bidder || bidder.cash < amt}
                onClick={() => (isLocal ? handleBidClick(amt) : onBid(bidderId, amt))}
                className="px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                Bid {formatMoney(amt)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => (isLocal ? handlePassClick() : onPass(bidderId))}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#2D333D] text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#232833] cursor-pointer whitespace-nowrap"
            >
              Pass
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
