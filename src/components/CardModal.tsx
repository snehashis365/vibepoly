import { useEffect, useState } from 'react';
import { formatActiveCardForViewer } from '../game/rules';
import type { ActiveCardDisplay, PlayerState } from '../game/types';
import { SpecialTileArt } from './SpecialTileArt';

interface CardModalProps {
  activeCard: ActiveCardDisplay;
  viewerPlayerId: string;
  players: PlayerState[];
  autoCloseMs?: number;
  onDismiss: () => void;
}

export function CardModal({
  activeCard,
  viewerPlayerId,
  players,
  autoCloseMs,
  onDismiss,
}: CardModalProps) {
  const isJail = activeCard.card.effect.type === 'go_to_audit';
  const isNews = activeCard.card.deck === 'market_news';
  const accent = isJail ? '#DC2626' : isNews ? '#EA580C' : '#0D9488';
  const view = formatActiveCardForViewer(activeCard, viewerPlayerId, players);
  const isPositive = Boolean(view.personalNote?.startsWith('+'));
  const [barStarted, setBarStarted] = useState(false);

  useEffect(() => {
    setBarStarted(false);
    if (!autoCloseMs) return;
    const raf = window.requestAnimationFrame(() => setBarStarted(true));
    return () => window.cancelAnimationFrame(raf);
  }, [autoCloseMs, activeCard.card.id, activeCard.playerId]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0C0F14]/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={view.headline}
    >
      <div
        className="vp-modal-in w-full max-w-[390px] rounded-2xl bg-[#FFFDF7] text-[#181B22] border-2 shadow-2xl overflow-hidden"
        style={{ borderColor: accent }}
      >
        <div
          className="px-5 py-3 text-white flex items-center justify-between gap-2"
          style={{ backgroundColor: accent }}
        >
          <span className="font-mono text-xs font-extrabold tracking-wider uppercase">
            {isJail ? 'Go to Jail' : isNews ? 'Market News' : 'SMS Alert!'}
          </span>
          <span className="text-xs font-semibold opacity-95 truncate">{activeCard.playerName}</span>
        </div>
        <div className="p-6 text-center space-y-3">
          <div className="flex justify-center">
            <div className="p-2 rounded-2xl bg-[#F4F1EA] border border-[#E5DEC9] shadow-inner">
              <SpecialTileArt
                kind={isJail ? 'go_to_audit' : isNews ? 'market_news' : 'bank_statement'}
                size={64}
              />
            </div>
          </div>
          <h3 className="font-display font-extrabold text-xl text-[#181B22] leading-snug">
            {view.headline}
          </h3>
          <p className="text-sm text-[#475569] leading-relaxed">
            {view.message}
          </p>
          {view.personalNote && (
            <div
              className={`inline-flex items-center px-3 py-1 rounded-full font-mono text-xs font-extrabold ${
                isPositive
                  ? 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC]'
                  : 'bg-[#FEE2E2] text-[#991B1B] border border-[#FCA5A5]'
              }`}
            >
              {view.personalNote}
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
        {autoCloseMs && autoCloseMs > 0 && (
          <div className="h-1 w-full bg-[#E5DEC9] overflow-hidden">
            <div
              className="h-full origin-left"
              style={{
                backgroundColor: accent,
                transform: barStarted ? 'scaleX(0)' : 'scaleX(1)',
                transition: barStarted ? `transform ${autoCloseMs}ms linear` : 'none',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
