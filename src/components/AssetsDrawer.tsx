import { ArrowLeftRight, ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react';
import { GROUP_COLORS, GROUP_LABELS } from '../game/boardData';
import {
  calculateNetWorth,
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  canUnmortgageSpace,
  formatMoney,
  getCategoryRivals,
  getDebtResolutionSuggestions,
  getUnmortgageCost,
} from '../game/rules';
import type { GameState, PropertyGroup, SpaceState } from '../game/types';
import { BrandLogo } from './BrandLogo';

interface AssetsDrawerProps {
  state: GameState;
  playerId: string | null;
  open: boolean;
  onToggleOpen: () => void;
  onSelectSpace: (spaceIndex: number) => void;
  onBuild: (spaceIndex: number) => void;
  onSell: (spaceIndex: number) => void;
  onMortgage: (spaceIndex: number) => void;
  onUnmortgage: (spaceIndex: number) => void;
  onOpenTrade?: (opponentId: string) => void;
}

const GROUP_ORDER: PropertyGroup[] = [
  'essentials',
  'fashion',
  'food',
  'social',
  'airlines',
  'ecommerce',
  'luxury_cars',
  'tech_ai',
];

export function AssetsDrawer({
  state,
  playerId,
  open,
  onToggleOpen,
  onSelectSpace,
  onBuild,
  onSell,
  onMortgage,
  onUnmortgage,
  onOpenTrade,
}: AssetsDrawerProps) {
  const player = playerId ? state.players.find((p) => p.id === playerId) : null;
  const isDebtMode = state.phase === 'debt' && state.debt?.debtorId === playerId;
  const debtHelp =
    isDebtMode && playerId
      ? getDebtResolutionSuggestions(state, playerId)
      : { sellable: [], mortgageable: [] };
  const sellableSet = new Set(debtHelp.sellable);
  const mortSet = new Set(debtHelp.mortgageable);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="Open Assets sidebar"
        className="hidden md:flex fixed left-3 top-14 z-20 items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#151920]/94 border border-[#2D333D] text-xs font-semibold text-[#F2F4F7] hover:border-[#D4A14A]/60 transition-colors cursor-pointer pointer-events-auto"
      >
        <span>Assets</span>
        <ChevronRight className="w-3.5 h-3.5 text-[#D4A14A]" />
      </button>
    );
  }

  const owned = player ? state.spaces.filter((s) => s.ownerId === player.id) : [];
  const netWorth = player ? calculateNetWorth(state, player.id) : 0;
  const groupedProps = new Map<string, SpaceState[]>();
  for (const s of owned) {
    const key = s.kind === 'property' && s.group ? s.group : s.kind === 'payment' ? 'payments' : 'couriers';
    const list = groupedProps.get(key) ?? [];
    list.push(s);
    groupedProps.set(key, list);
  }

  return (
    <aside
      aria-label="Assets"
      className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[25] max-h-[60dvh] rounded-t-2xl border-t border-x border-[#2D333D] bg-[#151920]/98 md:inset-x-auto md:left-3 md:top-14 md:bottom-20 md:max-h-none md:w-[240px] md:max-w-[82vw] md:rounded-xl md:border md:pb-0 md:z-20 md:bg-[#151920]/94 flex flex-col shadow-2xl pointer-events-auto overflow-hidden"
    >
      {/* Mobile sheet handle */}
      <div className="flex justify-center pt-2 pb-1 md:hidden">
        <span className="w-10 h-1 rounded-full bg-[#3A4150]" />
      </div>
      <div className="flex items-center justify-between px-4 md:px-3.5 py-2 md:py-2.5 border-b border-[#2D333D]">
        <div className="flex items-center gap-2 min-w-0">
          {player && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: player.accentColor }}
            />
          )}
          <span className="font-display font-bold text-sm truncate">
            {player ? `${player.name}'s Assets` : 'Assets'}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Collapse Assets sidebar"
          className="p-1.5 md:p-1 rounded-lg md:rounded hover:bg-[#232833] text-[#9DA5B4] hover:text-[#F2F4F7] cursor-pointer"
        >
          <ChevronLeft className="hidden md:block w-4 h-4" />
          <X className="md:hidden w-4 h-4" />
        </button>
      </div>

      {player && (
        <div className="grid grid-cols-2 gap-2 px-3.5 py-2.5 border-b border-[#2D333D] bg-[#1A1F28]/60">
          <div>
            <div className="text-[10px] text-[#9DA5B4] uppercase tracking-wider">Cash</div>
            <div className="font-mono font-bold text-base tabular-nums text-[#F2F4F7]">
              {formatMoney(player.cash)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#9DA5B4] uppercase tracking-wider">Net Worth</div>
            <div className="font-mono font-bold text-base tabular-nums text-[#D4A14A]">
              {formatMoney(netWorth)}
            </div>
          </div>
          {player.waiverCards > 0 && (
            <div className="col-span-2 text-[11px] text-[#93C5FD]">
              Jail Pass cards held: <strong className="font-mono tabular-nums">{player.waiverCards}</strong>
            </div>
          )}
        </div>
      )}

      {isDebtMode && state.debt && (
        <div className="px-3.5 py-2 bg-[#78350F]/45 border-b border-[#F59E0B]/50 text-[11px] text-[#FDE68A]">
          Debt Helper: Raise{' '}
          <strong className="font-mono tabular-nums">
            {formatMoney(Math.max(0, state.debt.amount - (player?.cash ?? 0)))}
          </strong>{' '}
          using highlighted sell/mortgage controls.
        </div>
      )}

      <div className="flex-1 overflow-y-auto vp-scroll p-3 space-y-3">
        {owned.length === 0 ? (
          <div className="text-xs text-[#9DA5B4] text-center py-8 leading-relaxed">
            No brands owned yet. Roll the dice and land on an open brand to build your portfolio.
          </div>
        ) : (
          [...GROUP_ORDER, 'payments', 'couriers'].map((groupKey) => {
            const list = groupedProps.get(groupKey);
            if (!list || list.length === 0) return null;
            const color =
              groupKey === 'payments'
                ? '#4B5563'
                : groupKey === 'couriers'
                  ? '#64748B'
                  : GROUP_COLORS[groupKey as PropertyGroup];
            const label =
              groupKey === 'payments'
                ? 'Payment Platforms'
                : groupKey === 'couriers'
                  ? 'Courier Services'
                  : GROUP_LABELS[groupKey as PropertyGroup];

            const rivals = playerId ? getCategoryRivals(state, playerId, groupKey) : [];

            return (
              <div key={groupKey} className="space-y-1.5">
                <div className="flex items-center gap-2 text-[10px] font-semibold text-[#9DA5B4] uppercase tracking-wider">
                  <span className="w-2.5 h-2.5 rounded-[2px] shrink-0" style={{ backgroundColor: color }} />
                  <span className="truncate">{label}</span>
                </div>
                {rivals.length > 0 && onOpenTrade && (
                  <div className="flex flex-wrap gap-1 pb-0.5">
                    {rivals.map((rival) => (
                      <button
                        key={rival.ownerId}
                        type="button"
                        onClick={() => onOpenTrade(rival.ownerId)}
                        title={`Trade with ${rival.ownerName} (${rival.spaceNames.join(', ')})`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1E293B] border border-[#3B82F6]/40 text-[10px] text-[#93C5FD] hover:border-[#D4A14A] hover:text-[#FEF3C7] cursor-pointer max-w-full"
                      >
                        <ArrowLeftRight className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">
                          {rival.ownerName} ({rival.spaceNames.length})
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {list.map((space) => {
                  const buildCheck = playerId ? canBuildOnSpace(state, playerId, space.index) : { ok: false };
                  const sellCheck = playerId ? canSellOnSpace(state, playerId, space.index) : { ok: false };
                  const mortCheck = playerId ? canMortgageSpace(state, playerId, space.index) : { ok: false };
                  const unmortCheck = playerId ? canUnmortgageSpace(state, playerId, space.index) : { ok: false };
                  const isHighlighted = sellableSet.has(space.index) || mortSet.has(space.index);
                  const turnsLeft =
                    space.mortgaged && typeof space.mortgageTurnsLeft === 'number'
                      ? space.mortgageTurnsLeft
                      : null;

                  return (
                    <div
                      key={space.index}
                      className={`rounded-lg px-2.5 py-2 border transition-colors ${
                        isHighlighted
                          ? 'bg-[#78350F]/25 border-[#F59E0B]'
                          : 'bg-[#1D222C] border-[#2D333D]'
                      } ${space.mortgaged ? 'opacity-80' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectSpace(space.index)}
                          className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer hover:text-[#D4A14A]"
                        >
                          <BrandLogo spaceIndex={space.index} size={22} />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate">{space.name}</div>
                            <div
                              className={`text-[10px] font-mono tabular-nums ${
                                turnsLeft !== null && turnsLeft <= 1
                                  ? 'text-[#FCA5A5] font-bold'
                                  : turnsLeft !== null && turnsLeft <= 3
                                    ? 'text-[#FCD34D] font-bold'
                                    : 'text-[#9DA5B4]'
                              }`}
                            >
                              {space.mortgaged
                                ? turnsLeft === null
                                  ? 'Mortgaged'
                                  : turnsLeft <= 1
                                    ? 'Final turn!'
                                    : `Mortgaged · ${turnsLeft}t left`
                                : space.level === 5
                                  ? 'Global HQ'
                                  : space.level > 0
                                    ? `Tier ${space.level}/4`
                                    : `Val ${formatMoney(space.price)}`}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {space.kind === 'property' && (
                            <>
                              <button
                                type="button"
                                disabled={!sellCheck.ok}
                                title={sellCheck.reason ?? `Sell upgrade (+${formatMoney(Math.floor(space.buildCost / 2))})`}
                                aria-label={`Sell upgrade on ${space.name}`}
                                onClick={() => onSell(space.index)}
                                className="w-8 h-8 md:w-6 md:h-6 flex items-center justify-center rounded bg-[#262C37] text-[#F2F4F7] hover:bg-[#323A49] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5 md:w-3 md:h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!buildCheck.ok}
                                title={buildCheck.reason ?? `Upgrade (-${formatMoney(space.buildCost)})`}
                                aria-label={`Build upgrade on ${space.name}`}
                                onClick={() => onBuild(space.index)}
                                className="w-8 h-8 md:w-6 md:h-6 flex items-center justify-center rounded bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5 md:w-3 md:h-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={space.mortgaged ? !unmortCheck.ok : !mortCheck.ok}
                            title={
                              space.mortgaged
                                ? unmortCheck.reason ?? `Unmortgage (-${formatMoney(getUnmortgageCost(space))})`
                                : mortCheck.reason ?? `Mortgage (+${formatMoney(space.mortgageValue)})`
                            }
                            aria-label={`${space.mortgaged ? 'Unmortgage' : 'Mortgage'} ${space.name}`}
                            onClick={() =>
                              space.mortgaged ? onUnmortgage(space.index) : onMortgage(space.index)
                            }
                            className={`px-2.5 md:px-1.5 h-8 md:h-6 rounded text-xs md:text-[10px] font-mono font-bold cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                              space.mortgaged
                                ? 'bg-[#2E8555] text-white'
                                : 'bg-[#262C37] text-[#D4A14A] hover:bg-[#323A49]'
                            }`}
                          >
                            M
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
