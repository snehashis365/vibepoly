import { ArrowLeftRight, X } from 'lucide-react';
import { UPGRADE_TIER_LABELS } from '../game/boardData';
import {
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  canTradeSpace,
  canUnmortgageSpace,
  formatMoney,
  getUnmortgageCost,
} from '../game/rules';
import type { GameState } from '../game/types';
import { BrandLogo } from './BrandLogo';
import { SpecialTileArt } from './SpecialTileArt';

interface DeedModalProps {
  state: GameState;
  spaceIndex: number;
  actingPlayerId: string | null;
  onBuild: (spaceIndex: number) => void;
  onSell: (spaceIndex: number) => void;
  onMortgage: (spaceIndex: number) => void;
  onUnmortgage: (spaceIndex: number) => void;
  onTradeWithOwner?: (ownerId: string, spaceIndex: number) => void;
  onClose: () => void;
}

export function DeedModal({
  state,
  spaceIndex,
  actingPlayerId,
  onBuild,
  onSell,
  onMortgage,
  onUnmortgage,
  onTradeWithOwner,
  onClose,
}: DeedModalProps) {
  const space = state.spaces[spaceIndex];
  if (!space) return null;

  const owner = space.ownerId ? state.players.find((p) => p.id === space.ownerId) : null;
  const actingPlayer = actingPlayerId
    ? state.players.find((p) => p.id === actingPlayerId)
    : null;
  const isOwner = !!actingPlayerId && space.ownerId === actingPlayerId;
  const canOpenTradeWithOwner =
    !!onTradeWithOwner &&
    !!owner &&
    !owner.bankrupt &&
    !!actingPlayer &&
    !actingPlayer.isBot &&
    !actingPlayer.bankrupt &&
    !isOwner &&
    space.price > 0 &&
    state.phase !== 'lobby' &&
    state.phase !== 'game_over';
  const spaceTradable =
    !!owner && canOpenTradeWithOwner && canTradeSpace(state, owner.id, space.index);
  const buildCheck = actingPlayerId ? canBuildOnSpace(state, actingPlayerId, spaceIndex) : { ok: false };
  const sellCheck = actingPlayerId ? canSellOnSpace(state, actingPlayerId, spaceIndex) : { ok: false };
  const mortCheck = actingPlayerId ? canMortgageSpace(state, actingPlayerId, spaceIndex) : { ok: false };
  const unmortCheck = actingPlayerId ? canUnmortgageSpace(state, actingPlayerId, spaceIndex) : { ok: false };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-[#0C0F14]/70 p-0 md:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${space.name} title deed`}
    >
      <div
        className="vp-modal-in w-full max-w-[392px] max-h-[88dvh] overflow-y-auto rounded-t-2xl md:rounded-xl pb-[env(safe-area-inset-bottom)] md:pb-0 bg-[#F4F1EA] text-[#181B22] border border-[#262A32] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 text-white flex items-start justify-between gap-3"
          style={{ backgroundColor: space.color }}
        >
          <div className="flex items-center gap-3 min-w-0">
            {space.price > 0 ? (
              <div className="p-1 rounded-lg bg-white/95 shadow-sm shrink-0">
                <BrandLogo spaceIndex={space.index} size={36} alt={space.name} />
              </div>
            ) : (
              <div className="p-1 rounded-lg bg-white/95 shadow-sm shrink-0">
                <SpecialTileArt kind={space.kind} spaceIndex={space.index} size={38} />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[10px] font-mono opacity-90 uppercase tracking-wider whitespace-nowrap">
                {space.category} · Space #{space.index}
              </div>
              <h2 className="font-display font-extrabold text-xl leading-tight mt-0.5 truncate">
                {space.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close deed inspector"
            className="p-1.5 rounded-lg bg-black/20 hover:bg-black/35 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Ownership / Status line */}
          <div className="flex items-center justify-between text-xs border-b border-[#D6D0C4] pb-3">
            <span className="text-[#525866]">
              Owner:{' '}
              <strong className="text-[#181B22]">
                {owner ? owner.name : space.price > 0 ? 'Unowned' : 'Public Space'}
              </strong>
            </span>
            {space.price > 0 && (
              <span className="font-mono font-bold tabular-nums text-[#181B22]">
                {formatMoney(space.price)}
              </span>
            )}
          </div>

          {space.mortgaged && (
            <div className="px-3 py-2 rounded-lg bg-[#FEF3C7] border border-[#D97706]/40 text-[#92400E] text-xs font-semibold">
              Mortgaged — no rent collected until redeemed ({formatMoney(getUnmortgageCost(space))}).
              {typeof space.mortgageTurnsLeft === 'number' && (
                <span className="block mt-1 font-mono text-[11px]">
                  {space.mortgageTurnsLeft <= 1
                    ? 'Final owner turn before reverting to the bank!'
                    : `${space.mortgageTurnsLeft} owner turns left before reverting to the bank.`}
                </span>
              )}
            </div>
          )}

          {space.kind === 'property' && (
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between py-1 border-b border-[#E4DFD4]">
                <span className="text-[#525866]">Base rent (2× on full set)</span>
                <span className="font-mono font-semibold tabular-nums">{formatMoney(space.rent[0])}</span>
              </div>
              {[1, 2, 3, 4, 5].map((tier) => (
                <div
                  key={tier}
                  className={`flex justify-between py-1 px-1.5 rounded ${
                    space.level === tier ? 'bg-[#D4A14A]/25 font-bold' : ''
                  }`}
                >
                  <span className="text-[#333A46]">{UPGRADE_TIER_LABELS[tier]}</span>
                  <span className="font-mono tabular-nums">{formatMoney(space.rent[tier])}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 border-t border-[#D6D0C4] text-[#525866]">
                <span>Upgrade cost</span>
                <span className="font-mono font-semibold tabular-nums text-[#181B22]">
                  {formatMoney(space.buildCost)} each
                </span>
              </div>
              <div className="flex justify-between text-[#525866]">
                <span>Mortgage value</span>
                <span className="font-mono font-semibold tabular-nums text-[#181B22]">
                  {formatMoney(space.mortgageValue)}
                </span>
              </div>
            </div>
          )}

          {space.kind === 'payment' && (
            <div className="space-y-1.5 text-xs">
              {[1, 2, 3, 4].map((count) => (
                <div key={count} className="flex justify-between py-1 border-b border-[#E4DFD4]">
                  <span className="text-[#525866]">
                    {count} Payment {count === 1 ? 'Platform' : 'Platforms'} owned
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatMoney(space.rent[count - 1])}
                  </span>
                </div>
              ))}
              <div className="flex justify-between pt-1 text-[#525866]">
                <span>Mortgage value</span>
                <span className="font-mono font-semibold tabular-nums text-[#181B22]">
                  {formatMoney(space.mortgageValue)}
                </span>
              </div>
            </div>
          )}

          {space.kind === 'courier' && (
            <div className="space-y-2 text-xs text-[#333A46]">
              <p>If 1 Courier Service is owned, fee is <strong>4×</strong> the dice roll.</p>
              <p>If both FedEx & DHL are owned, fee is <strong>10×</strong> the dice roll.</p>
              <div className="flex justify-between pt-2 border-t border-[#D6D0C4] text-[#525866]">
                <span>Mortgage value</span>
                <span className="font-mono font-semibold tabular-nums text-[#181B22]">
                  {formatMoney(space.mortgageValue)}
                </span>
              </div>
            </div>
          )}

          {space.price === 0 && (
            <p className="text-xs text-[#333A46] leading-relaxed">
              {space.kind === 'payday' &&
                `Collect ${formatMoney(state.houseRules.paydaySalary)} every time you pass Payday${state.houseRules.doublePaydayExact ? ' (2× on exact landing).' : '.'}`}
              {space.kind === 'audit' &&
                `Just visiting unless sent here by Go to Jail, 3 consecutive doubles, or a card. Exit with doubles, ${formatMoney(500)} bail, or a Jail Pass card.`}
              {space.kind === 'cashback' &&
                `Try your luck at the Casino! Pick 1–3 lucky numbers (1–6) and roll 1 die (1 pick: 5×, 2 picks: 2.5×, 3 picks: 1.5×).${state.houseRules.cashbackJackpot ? ` Plus, taxes & fines pool here — current jackpot: ${formatMoney(state.cashbackPot)}.` : ''}`}
              {space.kind === 'go_to_audit' &&
                'Busted! Move directly to Jail (#10). Do not collect Payday salary.'}
              {space.kind === 'tax' &&
                `Pay ${formatMoney(space.taxAmount ?? 1000)} to the bank${state.houseRules.cashbackJackpot ? ' (pooled into the Casino jackpot).' : '.'}`}
              {space.kind === 'market_news' && 'Draw the top card from the Market News deck.'}
              {space.kind === 'bank_statement' && 'Ping! Draw the top card from the SMS Alert! deck.'}
            </p>
          )}

          {isOwner && space.price > 0 && (
            <div className="pt-2 border-t border-[#D6D0C4] grid grid-cols-2 gap-2">
              {space.kind === 'property' && (
                <>
                  <button
                    type="button"
                    disabled={!buildCheck.ok}
                    title={buildCheck.reason}
                    onClick={() => onBuild(space.index)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#181B22] text-[#F4F1EA] hover:bg-[#262B36] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    + Upgrade
                  </button>
                  <button
                    type="button"
                    disabled={!sellCheck.ok}
                    title={sellCheck.reason}
                    onClick={() => onSell(space.index)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold border border-[#181B22]/30 text-[#181B22] hover:bg-[#E4DFD4] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    - Sell (+{formatMoney(Math.floor(space.buildCost / 2))})
                  </button>
                </>
              )}
              {!space.mortgaged ? (
                <button
                  type="button"
                  disabled={!mortCheck.ok}
                  title={mortCheck.reason}
                  onClick={() => onMortgage(space.index)}
                  className="col-span-2 px-3 py-2 rounded-lg text-xs font-semibold border border-[#B45309]/40 text-[#92400E] bg-[#FEF3C7]/60 hover:bg-[#FEF3C7] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Mortgage (+{formatMoney(space.mortgageValue)})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!unmortCheck.ok}
                  title={unmortCheck.reason}
                  onClick={() => onUnmortgage(space.index)}
                  className="col-span-2 px-3 py-2 rounded-lg text-xs font-semibold bg-[#2E8555] text-white hover:bg-[#256D46] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Unmortgage ({formatMoney(getUnmortgageCost(space))})
                </button>
              )}
            </div>
          )}

          {canOpenTradeWithOwner && owner && onTradeWithOwner && (
            <div className="pt-2 border-t border-[#D6D0C4] space-y-1.5">
              <button
                type="button"
                onClick={() => onTradeWithOwner(owner.id, space.index)}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold bg-[#181B22] text-[#F4F1EA] hover:bg-[#262B36] transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#D4A14A]" />
                <span>
                  Trade with {owner.name}
                </span>
              </button>
              {!spaceTradable && (
                <div className="text-[11px] text-[#525866] text-center">
                  Opens trade window (upgrades in this color set must be sold before trading this deed).
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
