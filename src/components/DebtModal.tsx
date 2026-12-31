import { useState } from 'react';
import { AlertTriangle, Banknote, Minus, X } from 'lucide-react';
import {
  canMortgageSpace,
  canSellOnSpace,
  formatMoney,
  getMortgageExpiryTurns,
} from '../game/rules';
import type { GameState } from '../game/types';
import { BrandLogo } from './BrandLogo';

interface DebtModalProps {
  state: GameState;
  canAct: boolean;
  onSell: (spaceIndex: number) => void;
  onMortgage: (spaceIndex: number) => void;
  onSettleDebt: () => void;
  onDeclareBankruptcy: () => void;
  onClose: () => void;
}

export function DebtModal({
  state,
  canAct,
  onSell,
  onMortgage,
  onSettleDebt,
  onDeclareBankruptcy,
  onClose,
}: DebtModalProps) {
  const [confirmBankrupt, setConfirmBankrupt] = useState(false);

  const debt = state.debt;
  if (!debt) return null;

  const debtor = state.players.find((p) => p.id === debt.debtorId);
  if (!debtor) return null;

  const creditor = debt.creditorId
    ? state.players.find((p) => p.id === debt.creditorId) ?? null
    : null;
  const creditorLabel = creditor ? creditor.name : 'the Bank';
  const shortfall = Math.max(0, debt.amount - debtor.cash);
  const canPayNow = canAct && shortfall === 0;
  const expiryTurns = getMortgageExpiryTurns(state);

  const ownedSpaces = state.spaces.filter((s) => s.ownerId === debtor.id);
  const liquidAssets = ownedSpaces
    .map((s) => ({
      space: s,
      sellCheck: canSellOnSpace(state, debtor.id, s.index),
      mortCheck: canMortgageSpace(state, debtor.id, s.index),
    }))
    .filter((entry) => entry.sellCheck.ok || entry.mortCheck.ok);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#0C0F14]/75 backdrop-blur-[2px] p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Debt settlement"
    >
      <div className="vp-modal-in w-full max-w-[490px] max-h-[90dvh] md:max-h-[90vh] flex flex-col rounded-t-2xl md:rounded-2xl pb-[env(safe-area-inset-bottom)] md:pb-0 bg-[#151920] border-t-2 border-x-2 md:border-2 border-[#F59E0B]/70 shadow-2xl overflow-hidden text-[#F2F4F7]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#451A03] via-[#78350F] to-[#451A03] border-b border-[#F59E0B]/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-[#FCD34D] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-base text-[#FEF3C7] leading-tight truncate">
                {canAct ? 'Settle Your Debt' : `${debtor.name} Owes Debt`}
              </h2>
              <p className="text-[11px] text-[#FDE68A]/90 truncate">
                {debt.reason} · Owed to <strong>{creditorLabel}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Minimize debt dialog"
            className="p-1.5 rounded-lg text-[#FDE68A] hover:bg-black/25 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 gap-2 px-5 py-3 bg-[#1B2029] border-b border-[#2D333D] text-center">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">Owed</div>
            <div className="font-mono font-extrabold text-base tabular-nums text-[#FCA5A5]">
              {formatMoney(debt.amount)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">
              {canAct ? 'Your Cash' : 'Cash'}
            </div>
            <div className="font-mono font-extrabold text-base tabular-nums text-[#F2F4F7]">
              {formatMoney(debtor.cash)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">Shortfall</div>
            <div
              className={`font-mono font-extrabold text-base tabular-nums ${
                shortfall > 0 ? 'text-[#FCD34D]' : 'text-[#4ADE80]'
              }`}
            >
              {shortfall > 0 ? formatMoney(shortfall) : 'Covered!'}
            </div>
          </div>
        </div>

        {/* Liquidation Controls */}
        <div className="flex-1 overflow-y-auto vp-scroll p-4 space-y-2.5">
          {canAct ? (
            liquidAssets.length === 0 ? (
              <div className="rounded-xl bg-[#1C212B] border border-[#2D333D] px-4 py-5 text-center space-y-1.5">
                <Banknote className="w-7 h-7 text-[#9DA5B4] mx-auto" />
                <p className="text-xs font-semibold text-[#F2F4F7]">
                  {shortfall === 0
                    ? 'You have enough cash to settle this debt!'
                    : 'No upgrades or mortgageable brands left to raise cash.'}
                </p>
                {shortfall > 0 && (
                  <p className="text-[11px] text-[#9DA5B4]">
                    Declare bankruptcy to transfer remaining cash to {creditorLabel}. All properties return to the bank for anyone to buy.
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                  <span>Raise Cash Fast</span>
                  <span className="text-[#FCD34D]">Mortgage reverts in {expiryTurns} turns</span>
                </div>
                {liquidAssets.map(({ space, sellCheck, mortCheck }) => (
                  <div
                    key={space.index}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#1D222C] border border-[#2D333D]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <BrandLogo spaceIndex={space.index} size={24} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{space.name}</div>
                        <div className="text-[10px] font-mono text-[#9DA5B4] tabular-nums">
                          {space.level > 0
                            ? `Tier ${space.level}/5 · Upgrade worth ${formatMoney(Math.floor(space.buildCost / 2))}`
                            : `Mortgage +${formatMoney(space.mortgageValue)} (${expiryTurns}t)`}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {sellCheck.ok && (
                        <button
                          type="button"
                          onClick={() => onSell(space.index)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-[#262C37] text-[#FDE68A] hover:bg-[#323A49] cursor-pointer whitespace-nowrap"
                        >
                          <Minus className="w-3 h-3" />
                          <span>Sell +{formatMoney(Math.floor(space.buildCost / 2))}</span>
                        </button>
                      )}
                      {mortCheck.ok && (
                        <button
                          type="button"
                          onClick={() => onMortgage(space.index)}
                          className="px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-[#78350F] border border-[#F59E0B]/60 text-[#FEF3C7] hover:bg-[#92400E] cursor-pointer whitespace-nowrap"
                        >
                          Mortgage +{formatMoney(space.mortgageValue)}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )
          ) : (
            <div className="rounded-xl bg-[#1C212B] border border-[#2D333D] px-4 py-6 text-center text-xs text-[#CBD5E1]">
              Waiting for <strong>{debtor.name}</strong> to raise cash and pay {formatMoney(debt.amount)} to {creditorLabel}.
            </div>
          )}

          {/* Bankruptcy clarity banner */}
          {canAct && confirmBankrupt && (
            <div className="rounded-xl bg-[#450A0A]/80 border border-[#EF4444]/70 p-3 space-y-2 text-xs">
              <p className="text-[#FEE2E2] leading-snug">
                <strong>Confirm Bankruptcy:</strong> Your remaining cash ({formatMoney(debtor.cash)}) goes to <strong>{creditorLabel}</strong>. All your properties return straight to the bank unowned so other players can buy them immediately upon landing.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmBankrupt(false)}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-[#262C37] text-[#CBD5E1] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onDeclareBankruptcy}
                  className="px-3 py-1.5 rounded-md text-xs font-bold bg-[#DC2626] text-white hover:bg-[#EF4444] cursor-pointer"
                >
                  Yes, Declare Bankruptcy
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {canAct && (
          <div className="px-5 py-3.5 border-t border-[#2D333D] bg-[#12161C] flex flex-wrap items-center justify-between gap-2">
            {!confirmBankrupt ? (
              <button
                type="button"
                onClick={() => setConfirmBankrupt(true)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#7F1D1D] text-[#FEE2E2] hover:bg-[#991B1B] cursor-pointer"
              >
                Declare Bankruptcy
              </button>
            ) : (
              <span className="text-[10px] text-[#FCA5A5]">Review bankruptcy notice above</span>
            )}
            <button
              type="button"
              disabled={!canPayNow}
              onClick={onSettleDebt}
              className="px-5 py-2 rounded-lg text-xs font-bold bg-[#2E8555] text-white hover:bg-[#256D46] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Pay Debt {formatMoney(debt.amount)}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
