import React from 'react';
import { Ban, RefreshCw } from 'lucide-react';
import type { UnoCard as UnoCardType, UnoColor } from '../../uno/types';

export const UNO_COLOR_HEX: Record<UnoColor, string> = {
  red: '#e53935',
  yellow: '#f6c416',
  green: '#2b9d4c',
  blue: '#1c76d2',
};

export const UNO_COLOR_DARK_HEX: Record<UnoColor, string> = {
  red: '#b71c1c',
  yellow: '#c49600',
  green: '#1b6f33',
  blue: '#124e91',
};

interface UnoCardProps {
  card: UnoCardType;
  size?: 'sm' | 'md' | 'lg';
  playable?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  onClick?: () => void;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; corner: string; center: string; icon: number }> = {
  sm: { box: 'w-12 h-[4.5rem] rounded-lg p-[3px]', corner: 'text-[9px]', center: 'text-lg', icon: 18 },
  md: { box: 'w-[4.5rem] h-[6.5rem] sm:w-[5.25rem] sm:h-[7.5rem] rounded-xl p-[4px]', corner: 'text-[11px] sm:text-xs', center: 'text-3xl sm:text-4xl', icon: 28 },
  lg: { box: 'w-24 h-36 sm:w-28 sm:h-40 rounded-2xl p-[5px]', corner: 'text-xs sm:text-sm', center: 'text-4xl sm:text-5xl', icon: 34 },
};

function renderCornerSymbol(card: UnoCardType): string {
  if (card.kind === 'number') return String(card.value ?? 0);
  if (card.kind === 'skip') return '⊘';
  if (card.kind === 'reverse') return '⇄';
  if (card.kind === 'draw2') return '+2';
  if (card.kind === 'wild') return 'W';
  return '+4';
}

export const UnoCard: React.FC<UnoCardProps> = ({
  card,
  size = 'md',
  playable = false,
  dimmed = false,
  selected = false,
  onClick,
  className = '',
}) => {
  const sz = SIZE_CLASSES[size];
  const isWild = card.color === 'wild';
  const bg = isWild ? '#181b21' : UNO_COLOR_HEX[card.color as UnoColor];
  const cornerText = renderCornerSymbol(card);
  const textColor = isWild ? '#181b21' : bg;

  const content = (
    <div
      className={[
        'relative select-none bg-white shadow-[0_6px_16px_rgba(0,0,0,0.42)] transition-all duration-150 shrink-0',
        sz.box,
        playable
          ? 'ring-2 ring-amber-300/90 shadow-[0_0_18px_rgba(246,196,22,0.45),0_8px_20px_rgba(0,0,0,0.5)] cursor-pointer hover:-translate-y-3 hover:scale-105 active:scale-95'
          : '',
        selected ? '-translate-y-4 scale-105 ring-2 ring-white' : '',
        dimmed ? 'opacity-55 saturate-75' : '',
        onClick && !playable ? 'cursor-default' : '',
        className,
      ].join(' ')}
    >
      <div
        className="relative w-full h-full rounded-[inherit] overflow-hidden flex items-center justify-center"
        style={{ background: bg }}
      >
        {/* Inner tilted oval */}
        {isWild ? (
          <div className="relative w-[84%] h-[78%] -rotate-[22deg] rounded-[50%] overflow-hidden bg-white shadow-inner flex items-center justify-center border-2 border-white">
            <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
              <div style={{ background: UNO_COLOR_HEX.red }} />
              <div style={{ background: UNO_COLOR_HEX.blue }} />
              <div style={{ background: UNO_COLOR_HEX.yellow }} />
              <div style={{ background: UNO_COLOR_HEX.green }} />
            </div>
            {card.kind === 'wild4' && (
              <div className="absolute inset-0 flex items-center justify-center rotate-[22deg]">
                <span className="font-black text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)] tracking-tighter text-2xl sm:text-3xl">
                  +4
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="relative w-[82%] h-[78%] -rotate-[22deg] rounded-[50%] bg-white shadow-inner flex items-center justify-center">
            <div className="rotate-[22deg] flex items-center justify-center" style={{ color: textColor }}>
              {card.kind === 'number' && (
                <span
                  className={[
                    'font-black leading-none tracking-tighter drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]',
                    sz.center,
                  ].join(' ')}
                >
                  {card.value ?? 0}
                </span>
              )}
              {card.kind === 'skip' && <Ban size={sz.icon} strokeWidth={3.1} />}
              {card.kind === 'reverse' && <RefreshCw size={sz.icon} strokeWidth={2.9} />}
              {card.kind === 'draw2' && (
                <span
                  className={[
                    'font-black leading-none tracking-tighter',
                    size === 'sm' ? 'text-base' : size === 'md' ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl',
                  ].join(' ')}
                >
                  +2
                </span>
              )}
            </div>
          </div>
        )}

        {/* Top-left corner index */}
        <span
          className={[
            'absolute top-[3px] left-[5px] font-black leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]',
            sz.corner,
          ].join(' ')}
        >
          {cornerText}
        </span>

        {/* Bottom-right corner index */}
        <span
          className={[
            'absolute bottom-[3px] right-[5px] font-black leading-none text-white rotate-180 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]',
            sz.corner,
          ].join(' ')}
        >
          {cornerText}
        </span>
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={!playable && dimmed}
        className="bg-transparent border-0 p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-xl"
      >
        {content}
      </button>
    );
  }

  return content;
};

interface UnoCardBackProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  count?: number;
}

const BACK_SIZES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'w-5 h-7 rounded-[4px] p-[1.5px] text-[6px]',
  sm: 'w-12 h-[4.5rem] rounded-lg p-[3px] text-[10px]',
  md: 'w-[4.5rem] h-[6.5rem] sm:w-[5.25rem] sm:h-[7.5rem] rounded-xl p-[4px] text-sm',
  lg: 'w-24 h-36 sm:w-28 sm:h-40 rounded-2xl p-[5px] text-lg',
};

export const UnoCardBack: React.FC<UnoCardBackProps> = ({ size = 'md', className = '', count }) => {
  return (
    <div
      className={[
        'relative select-none bg-white shadow-[0_6px_16px_rgba(0,0,0,0.42)] shrink-0',
        BACK_SIZES[size],
        className,
      ].join(' ')}
    >
      <div className="relative w-full h-full rounded-[inherit] bg-[#171a20] overflow-hidden flex items-center justify-center">
        <div className="w-[82%] h-[74%] -rotate-[22deg] rounded-[50%] bg-[#e53935] border border-white/80 flex items-center justify-center shadow-inner">
          <span className="font-black italic tracking-tighter text-[#f6c416] drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
            {size === 'xs' ? 'U' : 'UNO'}
          </span>
        </div>
        {count !== undefined && (
          <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-full bg-[#16191f] border border-white/25 text-[10px] font-bold text-white tabular-nums">
            {count}
          </span>
        )}
      </div>
    </div>
  );
};
