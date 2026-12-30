import { useEffect, useState } from 'react';
import { formatMoney } from '../game/rules';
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
  const [now, setNow] = useState(Date.now());
  const [selectedLocalBidder, setSelectedLocalBidder] = useState(actingPlayerId);

  useEffect(() => {
    setSelectedLocalBidder(actingPlayerId);
  }, [actingPlayerId]);

  useEffect(() => {
    if (!auction) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= auction.endsAt) {
        onExpire();
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [auction, onExpire]);

  if (!auction) return null;

  const space = state.spaces[auction.spaceIndex];
  const leader = auction.highestBidderId
    ? state.players.find((p) => p.id === auction.highestBidderId)
    : null;
  const secondsLeft = Math.max(0, Math.ceil((auction.endsAt - now) / 1000));
  const bidderId = state.mode === 'local' ? selectedLocalBidder : actingPlayerId;
  const bidder = state.players.find((p) => p.id === bidderId);

  const startBid = auction.startingBid ?? 1000;
  const minBid = auction.highestBid > 0 ? auction.highestBid + 1000 : startBid;
  const quickBids =
    auction.highestBid > 0
      ? [minBid, auction.highestBid + 5000, auction.highestBid + 10000]
      : [startBid, startBid + 4000, startBid + 9000];

  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 w-[min(660px,94vw)] rounded-xl bg-[#151920]/96 border border-[#D4A14A]/70 shadow-2xl px-4 py-3 text-[#F2F4F7] pointer-events-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2D333D]">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo spaceIndex={space.index} size={26} />
          <div className="min-w-0">
            <div className="font-display font-bold text-sm truncate">
              Live Auction: {space.name}
            </div>
            <div className="text-[10px] text-[#9DA5B4] font-mono tabular-nums">
              List {formatMoney(space.price)} · Start {formatMoney(startBid)} ({state.houseRules.auctionStartPercent ?? 10}%)
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
          <span className="text-[#D4A14A] font-bold">
            High: {auction.highestBid > 0 ? `${formatMoney(auction.highestBid)} (${leader?.name})` : 'No bids'}
          </span>
          <span className="px-2 py-0.5 rounded bg-[#262B35] text-[#F2F4F7] font-bold">
            {secondsLeft}s
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5">
        {state.mode === 'local' ? (
          <select
            aria-label="Choose bidder"
            value={selectedLocalBidder}
            onChange={(e) => setSelectedLocalBidder(e.target.value)}
            className="bg-[#21262F] border border-[#2D333D] rounded-lg px-2.5 py-1.5 text-xs text-[#F2F4F7]"
          >
            {state.players
              .filter((p) => !p.bankrupt && !p.isBot)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatMoney(p.cash)})
                </option>
              ))}
          </select>
        ) : (
          <span className="text-xs text-[#9DA5B4]">
            Your cash: <strong className="font-mono text-[#F2F4F7] tabular-nums">{formatMoney(bidder?.cash ?? 0)}</strong>
          </span>
        )}

        <div className="flex items-center gap-1.5">
          {quickBids.map((amt) => (
            <button
              key={amt}
              type="button"
              disabled={!bidder || bidder.cash < amt}
              onClick={() => onBid(bidderId, amt)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              Bid {formatMoney(amt)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onPass(bidderId)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#2D333D] text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#232833] cursor-pointer whitespace-nowrap"
          >
            Pass
          </button>
        </div>
      </div>
    </div>
  );
}
