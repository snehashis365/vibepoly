import { Info, Sparkles } from 'lucide-react';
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
  const completesSet = (() => {
    if (!space.group) return false;
    const peers = state.spaces.filter((s) => s.group === space.group && s.index !== space.index);
    return peers.length > 0 && peers.every((s) => s.ownerId === active.id);
  })();

  const baseRent =
    space.kind === 'payment'
      ? '4×–10× dice'
      : space.kind === 'courier'
        ? formatMoney(space.rent[0] ?? 250)
        : formatMoney(space.rent[0] ?? 0);

  return (
    <div
      role="region"
      aria-label={`Purchase prompt for ${space.name}`}
      className="vp-bar-in fixed bottom-[calc(8.6rem+env(safe-area-inset-bottom))] md:bottom-[4.85rem] left-1/2 -translate-x-1/2 z-30 w-[min(520px,94vw)] rounded-xl bg-[#151920]/96 border shadow-2xl overflow-hidden pointer-events-auto"
      style={{ borderColor: `${space.color}B3` }}
    >
      <div className="h-1 w-full" style={{ backgroundColor: space.color }} aria-hidden="true" />
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <div className="p-1 rounded-lg bg-white/95 border border-black/10 shrink-0 shadow-sm">
          <BrandLogo spaceIndex={space.index} size={34} alt={space.name} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-display font-bold text-sm text-[#F2F4F7] truncate">
              {space.name}
            </span>
            {completesSet && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#14532D]/70 border border-[#22C55E]/45 text-[9px] font-bold uppercase tracking-wide text-[#86EFAC] shrink-0">
                <Sparkles className="w-2.5 h-2.5" />
                Full Set
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#CBD5E1]">
            <span className="text-[#D4A14A] font-bold">Price {formatMoney(space.price)}</span>
            <span className="text-[#9DA5B4]">Rent {baseRent}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onInspect(space.index)}
            title="View full title deed"
            aria-label={`Inspect ${space.name}`}
            className="p-2 rounded-lg bg-[#212630] border border-[#2D333D] text-[#CBD5E1] hover:text-white cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDecline}
            className="hidden sm:inline-flex px-2.5 py-2 rounded-lg text-xs font-semibold bg-[#262C37] text-[#CBD5E1] hover:text-white cursor-pointer whitespace-nowrap"
          >
            {state.houseRules.auctionsEnabled ? 'Auction' : 'Pass'}
          </button>
          <button
            type="button"
            disabled={!canAfford}
            onClick={onBuy}
            className="hidden sm:inline-flex px-3 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Buy
          </button>
        </div>
      </div>
    </div>
  );
}
