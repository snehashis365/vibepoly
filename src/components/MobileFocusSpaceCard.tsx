import { ArrowLeftRight, Info } from 'lucide-react';
import { formatCompactINR } from '../game/currency';
import { calculateRent, getActivePlayer } from '../game/rules';
import type { GameState } from '../game/types';
import { BrandLogo } from './BrandLogo';
import { SpecialTileArt } from './SpecialTileArt';

interface MobileFocusSpaceCardProps {
  state: GameState;
  actingPlayerId: string | null;
  onInspect: (spaceIndex: number) => void;
  onTradeWithOwner: (ownerId: string, spaceIndex: number) => void;
}

/**
 * Portrait-mobile-only live preview strip filling the open space above the board.
 * Renders a large, high-contrast brand logo and key details for the active player's
 * current space so players never have to squint at tiny tiles. Completely hidden >= 768px.
 */
export function MobileFocusSpaceCard({
  state,
  actingPlayerId,
  onInspect,
  onTradeWithOwner,
}: MobileFocusSpaceCardProps) {
  const active = getActivePlayer(state);
  if (!active) return null;

  const space = state.spaces[active.position];
  if (!space) return null;

  const owner = space.ownerId ? state.players.find((p) => p.id === space.ownerId) : null;
  const canTradeWithOwner =
    !!owner &&
    !owner.bankrupt &&
    !!actingPlayerId &&
    owner.id !== actingPlayerId &&
    state.phase !== 'lobby' &&
    state.phase !== 'game_over';

  const currentRent =
    owner && !space.mortgaged && space.price > 0
      ? calculateRent(state, space, state.lastDice ? state.lastDice[0] + state.lastDice[1] : 7)
      : null;

  const subtitle = (() => {
    if (space.price > 0) {
      if (space.mortgaged) {
        const turnsLeft =
          typeof space.mortgageTurnsLeft === 'number' ? `${space.mortgageTurnsLeft}t left` : 'paused';
        return `Mortgaged · ${turnsLeft}`;
      }
      if (owner) {
        return `${owner.name} · Rent ${formatCompactINR(currentRent ?? space.rent?.[0] ?? 0)}`;
      }
      return `Open · Buy ${formatCompactINR(space.price)}`;
    }
    if (space.taxAmount) return `Pay ${formatCompactINR(space.taxAmount)}`;
    if (space.kind === 'payday') return 'Collect salary when passing';
    if (space.kind === 'audit') return active.inTaxAudit ? 'In Jail' : 'Just Visiting';
    if (space.kind === 'go_to_audit') return 'Direct to Jail';
    if (space.kind === 'cashback') return 'Optional dice mini-game';
    if (space.kind === 'market_news') return 'Global event card';
    if (space.kind === 'bank_statement') return 'SMS Alert card';
    return space.category;
  })();

  return (
    <div
      data-testid="mobile-focus-space-card"
      className="w-full max-w-[390px] rounded-xl bg-[#151920] border border-[#2D333D] shadow-xl overflow-hidden flex items-stretch pointer-events-auto"
    >
      <div
        className="w-1.5 shrink-0"
        style={{ backgroundColor: space.color || '#D4A14A' }}
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={() => onInspect(space.index)}
        aria-label={`Inspect ${space.name}`}
        className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 text-left cursor-pointer"
      >
        <div className="shrink-0 flex items-center justify-center">
          {space.price > 0 ? (
            <BrandLogo spaceIndex={space.index} size={42} alt={space.name} />
          ) : (
            <div className="w-[42px] h-[42px] rounded-lg bg-[#F8FAFC] border border-black/10 flex items-center justify-center shadow-sm">
              <SpecialTileArt kind={space.kind} spaceIndex={space.index} size={30} />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-display font-bold text-sm text-[#F2F4F7] truncate">
              {space.name}
            </span>
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: active.accentColor }}
              title={`${active.name} is here`}
            />
          </div>

          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono tabular-nums text-[#CBD5E1] truncate">
            {owner && (
              <span
                className="w-2 h-2 rounded-[2px] shrink-0"
                style={{ backgroundColor: owner.accentColor }}
              />
            )}
            <span className="truncate">{subtitle}</span>
          </div>
        </div>
      </button>

      <div className="flex items-center gap-1 pr-2.5 shrink-0">
        {canTradeWithOwner && owner && (
          <button
            type="button"
            onClick={() => onTradeWithOwner(owner.id, space.index)}
            aria-label={`Trade with ${owner.name} for ${space.name}`}
            className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#1F2530] border border-[#D4A14A]/45 text-[#D4A14A] cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onInspect(space.index)}
          aria-label={`View ${space.name} details`}
          className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#1F2530] border border-[#2D333D] text-[#CBD5E1] cursor-pointer"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
