import { useEffect, useState } from 'react';
import { UPGRADE_TIER_LABELS } from '../game/boardData';
import { formatMoney } from '../game/rules';
import type { PlayerState, SpaceState } from '../game/types';
import { BrandLogo } from './BrandLogo';

export interface RentPopupData {
  id: number;
  payerId: string;
  ownerId: string;
  spaceIndex: number;
  amount: number;
  isFullSet?: boolean;
  diceTotal?: number;
  multiplier?: number;
}

interface RentModalProps {
  data: RentPopupData;
  space: SpaceState;
  players: PlayerState[];
  viewerPlayerId: string;
  autoCloseMs?: number;
  onDismiss: () => void;
}

export function RentModal({
  data,
  space,
  players,
  viewerPlayerId,
  autoCloseMs = 6500,
  onDismiss,
}: RentModalProps) {
  const [barStarted, setBarStarted] = useState(false);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setBarStarted(true));
    const timer = window.setTimeout(onDismiss, autoCloseMs);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [autoCloseMs, onDismiss]);

  const payer = players.find((p) => p.id === data.payerId);
  const owner = players.find((p) => p.id === data.ownerId);
  const payerName = payer?.name ?? 'Player';
  const ownerName = owner?.name ?? 'Owner';

  const isPayer = viewerPlayerId === data.payerId;
  const isOwner = viewerPlayerId === data.ownerId;

  const badgeLabel = isOwner
    ? 'Rent Collected'
    : isPayer
      ? 'Rent Paid'
      : 'Rent Payment';

  const headline = isOwner
    ? 'Rent Collected!'
    : isPayer
      ? 'Rent Paid!'
      : `${payerName} Paid Rent`;

  const amountText = isOwner
    ? `+${formatMoney(data.amount)}`
    : isPayer
      ? `-${formatMoney(data.amount)}`
      : formatMoney(data.amount);

  const message = isOwner
    ? `${payerName} landed on your ${space.name} and paid you ${formatMoney(data.amount)}.`
    : isPayer
      ? `You landed on ${space.name} and paid ${ownerName} ${formatMoney(data.amount)}.`
      : `${payerName} landed on ${space.name} and paid ${ownerName} ${formatMoney(data.amount)}.`;

  const amountBadgeClass = isOwner
    ? 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]'
    : isPayer
      ? 'bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
      : 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]';

  const details: string[] = [];
  if (space.kind === 'property' && space.level > 0) {
    const tier = UPGRADE_TIER_LABELS[space.level];
    if (tier) details.push(tier);
  }
  if (data.isFullSet) details.push('2× Full Set');
  if (data.multiplier && data.multiplier > 1) details.push(`${data.multiplier}× Card Rate`);
  if (data.diceTotal) details.push(`Dice roll: ${data.diceTotal}`);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0C0F14]/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={headline}
      onClick={onDismiss}
    >
      <div
        className="vp-modal-in w-full max-w-[390px] rounded-2xl bg-[#FFFDF7] text-[#181B22] border-2 shadow-2xl overflow-hidden relative"
        style={{ borderColor: space.color }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3 text-white flex items-center justify-between gap-2"
          style={{ backgroundColor: space.color }}
        >
          <span className="font-mono text-xs font-extrabold tracking-wider uppercase">
            {badgeLabel}
          </span>
          <span className="text-xs font-semibold opacity-95 truncate">{payerName}</span>
        </div>

        <div className="p-6 text-center space-y-3">
          <div className="flex justify-center">
            <div className="p-2.5 rounded-2xl bg-white border border-[#E5DEC9] shadow-sm">
              <BrandLogo spaceIndex={space.index} size={56} alt={space.name} />
            </div>
          </div>

          <div className="space-y-0.5">
            <h3 className="font-display font-extrabold text-xl text-[#181B22] leading-snug">
              {headline}
            </h3>
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#64748B]">
              {space.category} · {space.name}
            </div>
          </div>

          <div
            className={`inline-flex items-center px-4 py-1.5 rounded-full font-mono text-xl font-extrabold tabular-nums border ${amountBadgeClass}`}
          >
            {amountText}
          </div>

          <p className="text-sm text-[#475569] leading-relaxed">{message}</p>

          {details.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
              {details.map((label) => (
                <span
                  key={label}
                  className="px-2 py-0.5 rounded bg-[#F1ECE0] border border-[#E2D9C2] text-[10px] font-mono font-bold uppercase tracking-wide text-[#475569]"
                >
                  {label}
                </span>
              ))}
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={onDismiss}
              className="px-6 py-2.5 rounded-xl text-sm font-bold bg-[#181B22] text-[#F4F1EA] hover:bg-[#2A303C] transition-colors cursor-pointer"
            >
              Got it!
            </button>
          </div>
        </div>

        {/* Auto-close countdown bar */}
        <div className="h-1 w-full bg-[#E5DEC9] overflow-hidden">
          <div
            className="h-full origin-left"
            style={{
              backgroundColor: space.color,
              transform: barStarted ? 'scaleX(0)' : 'scaleX(1)',
              transition: barStarted ? `transform ${autoCloseMs}ms linear` : 'none',
            }}
          />
        </div>
      </div>
    </div>
  );
}
