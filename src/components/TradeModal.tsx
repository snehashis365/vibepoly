import { useMemo, useState } from 'react';
import { AlertCircle, ArrowLeftRight, Clock, Sparkles, X } from 'lucide-react';
import {
  canTradeSpace,
  formatMoney,
  getMaxTradeValueGap,
  getSpaceTradeValue,
  summarizeTradeValue,
  validateTradeOffer,
} from '../game/rules';
import type { GameState, TradeOffer } from '../game/types';
import { BrandLogo } from './BrandLogo';

interface TradeModalProps {
  state: GameState;
  fromPlayerId: string;
  toPlayerId: string;
  initialOffer?: TradeOffer | null;
  initialRequestSpaceIndex?: number;
  isMyTurn?: boolean;
  isEditingQueued?: boolean;
  onPropose: (offer: Omit<TradeOffer, 'id' | 'createdAt' | 'status'>, queue: boolean) => void;
  onClose: () => void;
}

export function TradeModal({
  state,
  fromPlayerId,
  toPlayerId,
  initialOffer,
  initialRequestSpaceIndex,
  isMyTurn = true,
  isEditingQueued = false,
  onPropose,
  onClose,
}: TradeModalProps) {
  const fromPlayer = state.players.find((p) => p.id === fromPlayerId);
  const toPlayer = state.players.find((p) => p.id === toPlayerId);

  const [offerCash, setOfferCash] = useState(initialOffer?.offerCash ?? 0);
  const [requestCash, setRequestCash] = useState(initialOffer?.requestCash ?? 0);
  const [offerSpaces, setOfferSpaces] = useState<number[]>(initialOffer?.offerSpaces ?? []);
  const [requestSpaces, setRequestSpaces] = useState<number[]>(() => {
    if (initialOffer?.requestSpaces) return initialOffer.requestSpaces;
    if (
      typeof initialRequestSpaceIndex === 'number' &&
      canTradeSpace(state, toPlayerId, initialRequestSpaceIndex)
    ) {
      return [initialRequestSpaceIndex];
    }
    return [];
  });
  const [offerWaivers, setOfferWaivers] = useState(initialOffer?.offerWaivers ?? 0);
  const [requestWaivers, setRequestWaivers] = useState(initialOffer?.requestWaivers ?? 0);

  const summary = useMemo(() => {
    if (!fromPlayer || !toPlayer) return null;
    return summarizeTradeValue(
      state,
      {
        fromPlayerId: fromPlayer.id,
        toPlayerId: toPlayer.id,
        offerCash,
        offerSpaces,
        offerWaivers,
        requestCash,
        requestSpaces,
        requestWaivers,
      },
      'sender'
    );
  }, [
    state,
    fromPlayer,
    toPlayer,
    offerCash,
    offerSpaces,
    offerWaivers,
    requestCash,
    requestSpaces,
    requestWaivers,
  ]);

  if (!fromPlayer || !toPlayer || !summary) return null;

  const fromTradable = state.spaces.filter((s) => canTradeSpace(state, fromPlayer.id, s.index));
  const toTradable = state.spaces.filter((s) => canTradeSpace(state, toPlayer.id, s.index));

  const toggleIndex = (list: number[], setList: (n: number[]) => void, idx: number) => {
    setList(list.includes(idx) ? list.filter((i) => i !== idx) : [...list, idx]);
  };

  const validation = useMemo(() => {
    return validateTradeOffer(state, {
      fromPlayerId: fromPlayer.id,
      toPlayerId: toPlayer.id,
      offerCash,
      offerSpaces,
      offerWaivers,
      requestCash,
      requestSpaces,
      requestWaivers,
    });
  }, [
    state,
    fromPlayer.id,
    toPlayer.id,
    offerCash,
    offerSpaces,
    offerWaivers,
    requestCash,
    requestSpaces,
    requestWaivers,
  ]);

  const maxGap = getMaxTradeValueGap(state);
  const gapExceeded = validation.gap > maxGap;

  const handleSubmit = () => {
    if (!validation.ok) return;
    onPropose(
      {
        fromPlayerId: fromPlayer.id,
        toPlayerId: toPlayer.id,
        offerCash,
        offerSpaces,
        offerWaivers,
        requestCash,
        requestSpaces,
        requestWaivers,
      },
      !isMyTurn
    );
    onClose();
  };

  const hasContent =
    offerCash > 0 ||
    requestCash > 0 ||
    offerSpaces.length > 0 ||
    requestSpaces.length > 0 ||
    offerWaivers > 0 ||
    requestWaivers > 0;

  const totalCombined = summary.offerTotal + summary.requestTotal;
  const offerSharePct =
    totalCombined > 0 ? Math.round((summary.offerTotal / totalCombined) * 100) : 50;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0C0F14]/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Trade builder"
    >
      <div
        className="w-full max-w-[700px] rounded-xl bg-[#151920] border border-[#2D333D] shadow-2xl overflow-hidden text-[#F2F4F7]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2D333D]">
          <div className="flex items-center gap-2 font-display font-bold text-base">
            <ArrowLeftRight className="w-4 h-4 text-[#D4A14A]" />
            <span>
              {isEditingQueued
                ? 'Edit Queued Trade'
                : isMyTurn
                  ? 'Propose Trade'
                  : 'Queue Trade for Your Turn'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trade builder"
            className="p-1.5 rounded-lg hover:bg-[#232833] text-[#9DA5B4] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[72vh] overflow-y-auto vp-scroll">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Sender Side */}
            <div className="space-y-3 bg-[#1C212B] p-3.5 rounded-lg border border-[#2D333D]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-sm truncate" style={{ color: fromPlayer.accentColor }}>
                  You offer ({fromPlayer.name})
                </span>
                <span className="text-[11px] font-mono text-[#9DA5B4] tabular-nums shrink-0">
                  Max {formatMoney(fromPlayer.cash)}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#9DA5B4]">Cash</span>
                  <div className="flex items-center gap-1">
                    <span className="text-[#9DA5B4] font-mono">₹</span>
                    <input
                      type="number"
                      aria-label="Offer cash amount"
                      min={0}
                      max={fromPlayer.cash}
                      step={100}
                      value={offerCash}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        setOfferCash(Number.isFinite(raw) ? Math.max(0, Math.min(fromPlayer.cash, Math.round(raw))) : 0);
                      }}
                      className="w-24 bg-[#151920] border border-[#2D333D] rounded px-2.5 py-0.5 text-right font-mono font-bold text-xs tabular-nums focus:outline-none focus:border-[#D4A14A] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={fromPlayer.cash}
                  step={100}
                  value={offerCash}
                  onChange={(e) => setOfferCash(Number(e.target.value))}
                  className="vp-slider w-full"
                />
              </div>

              {fromPlayer.waiverCards > 0 && (
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span>Jail Pass card(s) ({formatMoney(500)} est.)</span>
                  <input
                    type="number"
                    min={0}
                    max={fromPlayer.waiverCards}
                    value={offerWaivers}
                    onChange={(e) =>
                      setOfferWaivers(Math.max(0, Math.min(fromPlayer.waiverCards, Number(e.target.value))))
                    }
                    className="w-14 bg-[#151920] border border-[#2D333D] rounded px-2 py-1 text-right font-mono tabular-nums"
                  />
                </label>
              )}

              <div className="space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">Brands</div>
                {fromTradable.length === 0 ? (
                  <div className="text-[11px] text-[#9DA5B4]/70">No unbuilt brands available.</div>
                ) : (
                  fromTradable.map((s) => (
                    <label
                      key={s.index}
                      className={`flex items-center gap-2 text-xs px-2 py-1.5 rounded border cursor-pointer ${
                        offerSpaces.includes(s.index)
                          ? 'bg-[#262E3D] border-[#D4A14A]'
                          : 'bg-[#151920] border-[#2D333D]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={offerSpaces.includes(s.index)}
                        onChange={() => toggleIndex(offerSpaces, setOfferSpaces, s.index)}
                      />
                      <BrandLogo spaceIndex={s.index} size={20} />
                      <span className="truncate flex-1">{s.name}</span>
                      <span className="font-mono text-[10px] text-[#9DA5B4] tabular-nums">
                        {formatMoney(getSpaceTradeValue(s))}
                        {s.mortgaged ? '*' : ''}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            {/* Recipient Side */}
            <div className="space-y-3 bg-[#1C212B] p-3.5 rounded-lg border border-[#2D333D]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-sm truncate" style={{ color: toPlayer.accentColor }}>
                  You request ({toPlayer.name})
                </span>
                <span className="text-[11px] font-mono text-[#9DA5B4] tabular-nums shrink-0">
                  Max {formatMoney(toPlayer.cash)}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#9DA5B4]">Cash</span>
                  <div className="flex items-center gap-1">
                    <span className="text-[#9DA5B4] font-mono">₹</span>
                    <input
                      type="number"
                      aria-label="Request cash amount"
                      min={0}
                      max={toPlayer.cash}
                      step={100}
                      value={requestCash}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        setRequestCash(Number.isFinite(raw) ? Math.max(0, Math.min(toPlayer.cash, Math.round(raw))) : 0);
                      }}
                      className="w-24 bg-[#151920] border border-[#2D333D] rounded px-2.5 py-0.5 text-right font-mono font-bold text-xs tabular-nums focus:outline-none focus:border-[#D4A14A] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={toPlayer.cash}
                  step={100}
                  value={requestCash}
                  onChange={(e) => setRequestCash(Number(e.target.value))}
                  className="vp-slider w-full"
                />
              </div>

              {toPlayer.waiverCards > 0 && (
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span>Jail Pass card(s) ({formatMoney(500)} est.)</span>
                  <input
                    type="number"
                    min={0}
                    max={toPlayer.waiverCards}
                    value={requestWaivers}
                    onChange={(e) =>
                      setRequestWaivers(Math.max(0, Math.min(toPlayer.waiverCards, Number(e.target.value))))
                    }
                    className="w-14 bg-[#151920] border border-[#2D333D] rounded px-2 py-1 text-right font-mono tabular-nums"
                  />
                </label>
              )}

              <div className="space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#9DA5B4]">Brands</div>
                {toTradable.length === 0 ? (
                  <div className="text-[11px] text-[#9DA5B4]/70">No unbuilt brands available.</div>
                ) : (
                  toTradable.map((s) => (
                    <label
                      key={s.index}
                      className={`flex items-center gap-2 text-xs px-2 py-1.5 rounded border cursor-pointer ${
                        requestSpaces.includes(s.index)
                          ? 'bg-[#262E3D] border-[#D4A14A]'
                          : 'bg-[#151920] border-[#2D333D]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={requestSpaces.includes(s.index)}
                        onChange={() => toggleIndex(requestSpaces, setRequestSpaces, s.index)}
                      />
                      <BrandLogo spaceIndex={s.index} size={20} />
                      <span className="truncate flex-1">{s.name}</span>
                      <span className="font-mono text-[10px] text-[#9DA5B4] tabular-nums">
                        {formatMoney(getSpaceTradeValue(s))}
                        {s.mortgaged ? '*' : ''}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Live Side-by-Side Value Comparator */}
          <div className="rounded-xl bg-[#1A202B] border border-[#2D333D] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold text-[#F2F4F7]">Trade Comparison</span>
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span
                  className={
                    summary.netForSender > 300
                      ? 'text-[#86EFAC] font-bold'
                      : summary.netForSender < -300
                        ? 'text-[#FCA5A5] font-bold'
                        : 'text-[#D4A14A] font-bold'
                  }
                >
                  {summary.fairnessLabel}{' '}
                  {hasContent &&
                    `(${summary.netForSender >= 0 ? '+' : ''}${formatMoney(summary.netForSender)})`}
                </span>
              </div>
            </div>

            <div className="h-2 rounded-full bg-[#2A3140] overflow-hidden flex">
              <div
                className="h-full bg-[#EF4444]/85 transition-all"
                style={{ width: `${offerSharePct}%` }}
                title={`You give ${formatMoney(summary.offerTotal)}`}
              />
              <div
                className="h-full bg-[#10B981]/85 transition-all"
                style={{ width: `${100 - offerSharePct}%` }}
                title={`You get ${formatMoney(summary.requestTotal)}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div className="space-y-0.5">
                <div className="flex justify-between">
                  <span className="text-[#9DA5B4]">Total Offered</span>
                  <strong className="font-mono tabular-nums text-[#FCA5A5]">
                    {formatMoney(summary.offerTotal)}
                  </strong>
                </div>
                <div className="text-[10px] text-[#9DA5B4] font-mono tabular-nums">
                  Cash {formatMoney(offerCash)} · Deeds {formatMoney(summary.offerPropValue)}
                  {summary.offerWaiverValue > 0 && ` · Pass ${formatMoney(summary.offerWaiverValue)}`}
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="flex justify-between">
                  <span className="text-[#9DA5B4]">Total Requested</span>
                  <strong className="font-mono tabular-nums text-[#86EFAC]">
                    {formatMoney(summary.requestTotal)}
                  </strong>
                </div>
                <div className="text-[10px] text-[#9DA5B4] font-mono tabular-nums">
                  Cash {formatMoney(requestCash)} · Deeds {formatMoney(summary.requestPropValue)}
                  {summary.requestWaiverValue > 0 && ` · Pass ${formatMoney(summary.requestWaiverValue)}`}
                </div>
              </div>
            </div>

            {(summary.completesForSender.length > 0 || summary.completesForRecipient.length > 0) && (
              <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                {summary.completesForSender.map((g) => (
                  <span
                    key={`s-${g}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#14532D]/60 border border-[#22C55E]/40 text-[#86EFAC]"
                  >
                    <Sparkles className="w-3 h-3" />
                    Completes {g} for you
                  </span>
                ))}
                {summary.completesForRecipient.map((g) => (
                  <span
                    key={`r-${g}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#78350F]/55 border border-[#F59E0B]/40 text-[#FDE68A]"
                  >
                    <Sparkles className="w-3 h-3" />
                    Completes {g} for {toPlayer.name}
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono">
              <span className={gapExceeded ? 'text-[#FCA5A5] font-bold' : 'text-[#9DA5B4]'}>
                Value Gap: {formatMoney(validation.gap)} / {formatMoney(maxGap)} limit
              </span>
              {!isMyTurn && (
                <span className="inline-flex items-center gap-1 text-[#93C5FD]">
                  <Clock className="w-3 h-3" />
                  Auto-sends when your turn starts
                </span>
              )}
            </div>

            {hasContent && !validation.ok && validation.reason && (
              <div className="flex items-start gap-2 rounded-lg bg-[#450A0A]/80 border border-[#EF4444]/60 px-3 py-2 text-[11px] text-[#FEE2E2]">
                <AlertCircle className="w-4 h-4 shrink-0 text-[#FCA5A5] mt-0.5" />
                <span>{validation.reason}</span>
              </div>
            )}

            <div className="text-[10px] text-[#9DA5B4]/75">
              * Mortgaged brands are valued at 65% of mortgage value. Both sides are blocked if the value gap exceeds {formatMoney(maxGap)}.
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#2D333D]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#232833] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!hasContent || !validation.ok}
            onClick={handleSubmit}
            className="px-5 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {isEditingQueued
              ? 'Update Queued Offer'
              : isMyTurn
                ? 'Send Trade Offer'
                : 'Queue for My Turn'}
          </button>
        </div>
      </div>
    </div>
  );
}
