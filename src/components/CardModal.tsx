import type { ActiveCardDisplay } from '../game/types';

interface CardModalProps {
  activeCard: ActiveCardDisplay;
  onDismiss: () => void;
}

export function CardModal({ activeCard, onDismiss }: CardModalProps) {
  const isNews = activeCard.card.deck === 'market_news';
  const accent = isNews ? '#D9772B' : '#3B82F6';

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0C0F14]/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={activeCard.card.title}
    >
      <div className="w-full max-w-[360px] rounded-xl bg-[#F4F1EA] text-[#181B22] border-2 shadow-2xl overflow-hidden" style={{ borderColor: accent }}>
        <div className="px-5 py-3 text-white flex items-center justify-between" style={{ backgroundColor: accent }}>
          <span className="font-mono text-xs font-bold tracking-wider uppercase">
            {isNews ? 'Market News' : 'Bank Statement'}
          </span>
          <span className="text-xs opacity-90">{activeCard.playerName}</span>
        </div>
        <div className="p-6 text-center space-y-3">
          <h3 className="font-display font-extrabold text-xl text-[#181B22]">
            {activeCard.card.title}
          </h3>
          <p className="text-sm text-[#475569] leading-relaxed">
            {activeCard.card.description}
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onDismiss}
              className="px-6 py-2.5 rounded-lg text-sm font-semibold bg-[#181B22] text-[#F4F1EA] hover:bg-[#2A303C] transition-colors cursor-pointer"
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
