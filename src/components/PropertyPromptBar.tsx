import { Gavel, Info, Sparkles } from 'lucide-react';
import { formatMoney, getActivePlayer } from '../game/rules';
import type { GameState } from '../game/types';
import { BrandLogo } from './BrandLogo';

interface PropertyPromptBarProps {
  state: GameState;
  onBuy: () => void;
  onDecline: () => void;
  onInspect: (spaceIndex: number) => void;
}

export function PropertyPromptBar({
  state,
  onBuy,
  onDecline,
  onInspect,
}: PropertyPromptBarProps) {
  const active = getActivePlayer(state);
  const space =
    state.pendingBuySpaceIndex !== null ? state.spaces[state.pendingBuySpaceIndex] : null;
  if (!active || !space) return null;

  const canAfford = active.cash >= space.price;
  const cashAfter = active.cash - space.price;

  const groupPeers = space.group
    ? state.spaces.filter((s) => s.group === space.group)
    : space.kind === 'courier'
      ? state.spaces.filter((s) => s.kind === 'courier')
      : space.kind === 'payment'
        ? state.spaces.filter((s) => s.kind === 'payment')
        : [];
  const ownedInGroup = groupPeers.filter((s) => s.ownerId === active.id).length;
  const totalInGroup = groupPeers.length;
  const completesSet = Boolean(
    space.group && totalInGroup > 0 && ownedInGroup === totalInGroup - 1
  );

  const rentRows: Array<{ label: string; value: string }> =
    space.kind === 'property'
      ? [
          { label: 'Base Rent', value: formatMoney(space.rent[0] ?? 0) },
          { label: 'Full Set (2×)', value: formatMoney((space.rent[0] ?? 0) * 2) },
          { label: 'With HQ', value: formatMoney(space.rent[5] ?? 0) },
        ]
      : space.kind === 'payment'
        ? [
            { label: '1 Owned', value: '4× dice' },
            { label: '2 Owned', value: '6× dice' },
            { label: 'All 4', value: '10× dice' },
          ]
        : [
            { label: '1 Owned', value: formatMoney(space.rent[0] ?? 250) },
            { label: '2 Owned', value: formatMoney(space.rent[1] ?? 500) },
            { label: 'All 4', value: formatMoney(space.rent[3] ?? 2000) },
          ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0C0F14]/55 backdrop-blur-[2px] p-4 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Purchase decision for ${space.name}`}
    >
      <div
        className="vp-modal-in w-full max-w-[430px] rounded-2xl bg-[#151920] text-[#F2F4F7] border-2 shadow-2xl overflow-hidden"
        style={{ borderColor: space.color }}
      >
        {/* Header Band */}
        <div
          className="px-5 py-3 text-white flex items-center justify-between gap-2"
          style={{ backgroundColor: space.color }}
        >
          <span className="font-mono text-[11px] font-extrabold tracking-wider uppercase">
            Unowned {space.category}
          </span>
          <span className="font-mono text-[11px] font-bold opacity-95">
            Space #{space.index}
          </span>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Logo + Title */}
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="p-3 rounded-2xl bg-white border border-black/10 shadow-lg">
              <BrandLogo spaceIndex={space.index} size={64} alt={space.name} />
            </div>
            <div className="space-y-1">
              <h2 className="font-display font-extrabold text-2xl leading-tight tracking-tight text-[#F2F4F7]">
                {space.name}
              </h2>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {completesSet ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#14532D]/80 border border-[#22C55E]/60 text-[11px] font-bold text-[#86EFAC]">
                    <Sparkles className="w-3 h-3" />
                    Completes Full Set!
                  </span>
                ) : totalInGroup > 0 ? (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#212630] border border-[#2D333D] text-[11px] font-mono text-[#CBD5E1]">
                    {ownedInGroup} of {totalInGroup} owned by you
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Price / Cash Summary */}
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#1C212B] border border-[#2D333D] p-3 text-center">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">Price</div>
              <div className="font-mono font-extrabold text-base tabular-nums text-[#D4A14A]">
                {formatMoney(space.price)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">Your Cash</div>
              <div className="font-mono font-extrabold text-base tabular-nums text-[#F2F4F7]">
                {formatMoney(active.cash)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">
                {canAfford ? 'Left After' : 'Shortfall'}
              </div>
              <div
                className={`font-mono font-extrabold text-base tabular-nums ${
                  canAfford ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'
                }`}
              >
                {canAfford ? formatMoney(cashAfter) : `-${formatMoney(space.price - active.cash)}`}
              </div>
            </div>
          </div>

          {/* Rent Snapshot */}
          <div className="grid grid-cols-3 gap-2 text-center">
            {rentRows.map((row) => (
              <div
                key={row.label}
                className="rounded-lg bg-[#1A1F28] border border-[#262C37] px-2 py-2"
              >
                <div className="text-[10px] text-[#9DA5B4]">{row.label}</div>
                <div className="font-mono text-xs font-bold text-[#F2F4F7] tabular-nums mt-0.5">
                  {row.value}
                </div>
              </div>
            ))}
          </div>

          {/* Primary Decision Buttons */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onDecline}
              className="flex items-center justify-center gap-1.5 min-h-[46px] px-4 rounded-xl text-sm font-bold bg-[#262C37] border border-[#3A4150] text-[#F2F4F7] hover:bg-[#323A49] transition-colors cursor-pointer"
            >
              {state.houseRules.auctionsEnabled && <Gavel className="w-4 h-4 text-[#D4A14A]" />}
              <span>{state.houseRules.auctionsEnabled ? 'Send to Auction' : 'Pass'}</span>
            </button>
            <button
              type="button"
              disabled={!canAfford}
              onClick={onBuy}
              className="flex items-center justify-center gap-1.5 min-h-[46px] px-4 rounded-xl text-sm font-extrabold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <span>Buy {formatMoney(space.price)}</span>
            </button>
          </div>

          {/* Secondary full-deed link */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => onInspect(space.index)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9DA5B4] hover:text-[#F2F4F7] transition-colors cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
              <span>View Full Title Deed</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
