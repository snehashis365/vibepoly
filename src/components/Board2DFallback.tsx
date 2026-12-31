import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, ZoomIn, ZoomOut } from 'lucide-react';
import { formatCompactINR } from '../game/currency';
import { getBoardSpaceFooter } from '../game/rules';
import { getPlayerInitials } from '../three/atlas';
import type { GameState, SpaceState } from '../game/types';
import { BrandLogo } from './BrandLogo';
import { SpecialTileArt } from './SpecialTileArt';

interface Board2DFallbackProps {
  state: GameState;
  debtHighlightIndices: number[];
  selectedSpaceIndex?: number | null;
  onSelectSpace: (index: number) => void;
}

/** Maps board index 0..39 to an 11x11 CSS grid position (1-indexed row/col). */
function getGridCell(index: number): { row: number; col: number } {
  if (index <= 10) return { row: 11, col: 11 - index };
  if (index <= 20) return { row: 11 - (index - 10), col: 1 };
  if (index <= 30) return { row: 1, col: 1 + (index - 20) };
  return { row: 1 + (index - 30), col: 11 };
}

function Tile2D({
  space,
  state,
  highlighted,
  selected,
  zoomLevel,
  onClick,
}: {
  space: SpaceState;
  state: GameState;
  highlighted: boolean;
  selected: boolean;
  zoomLevel: 0 | 1 | 2;
  onClick: () => void;
}) {
  const { row, col } = getGridCell(space.index);
  const owner = space.ownerId ? state.players.find((p) => p.id === space.ownerId) : null;
  const footer = getBoardSpaceFooter(state, space);
  const occupants = state.players.filter((p) => !p.bankrupt && p.position === space.index);
  const zoomed = zoomLevel > 0;

  return (
    <button
      type="button"
      data-space-index={space.index}
      onClick={onClick}
      style={{
        gridRow: row,
        gridColumn: col,
        boxShadow: owner ? `inset 0 0 0 2px ${owner.accentColor}` : undefined,
      }}
      className={`relative flex flex-col justify-between ${
        zoomLevel === 2 ? 'p-1.5' : zoomLevel === 1 ? 'p-[2px]' : 'p-[1px] md:p-1.5'
      } text-left bg-[#F4F6F9] md:bg-[#FFFFFF] text-[#111827] border transition-colors overflow-hidden cursor-pointer hover:z-10 hover:ring-2 hover:ring-[#D4A14A] ${
        selected
          ? 'border-[#FDE047] ring-2 ring-[#FDE047] z-10'
          : highlighted
            ? 'border-[#F59E0B] ring-2 ring-[#F59E0B]'
            : owner
              ? 'border-[#111827]'
              : 'border-[#94A3B8] md:border-[#C9C2B3]'
      } ${space.mortgaged ? 'opacity-55' : ''}`}
      title={`${space.name}${footer ? ` (${footer.isRent ? `Rent ${footer.label}` : footer.label})` : ''}`}
    >
      {space.kind === 'property' ? (
        <div
          className={`w-full ${zoomLevel === 2 ? 'h-1.5' : zoomLevel === 1 ? 'h-1' : 'h-[3px] md:h-1.5'} rounded-[1px] md:rounded-[2px] shrink-0`}
          style={{ backgroundColor: space.color }}
        />
      ) : (
        <div
          className="w-full h-[3px] md:h-1 rounded-[1px] shrink-0 opacity-85 md:opacity-75"
          style={{ backgroundColor: space.color }}
        />
      )}

      <div
        className={`flex flex-col items-center justify-center ${
          zoomLevel === 1 ? 'gap-0' : 'gap-0.5'
        } w-full px-0 md:px-0.5 my-auto min-w-0 text-center`}
      >
        {space.price > 0 ? (
          <BrandLogo
            spaceIndex={space.index}
            size={zoomLevel === 2 ? 26 : zoomLevel === 1 ? 18 : 22}
            compactPad={zoomLevel <= 1}
            className="md:w-5 md:h-5"
          />
        ) : (
          <SpecialTileArt
            kind={space.kind}
            spaceIndex={space.index}
            size={zoomLevel === 2 ? 26 : zoomLevel === 1 ? 20 : 22}
          />
        )}
        <div
          className={`${
            zoomLevel === 2
              ? 'block text-[8px]'
              : zoomLevel === 1
                ? 'block text-[6.5px]'
                : 'hidden md:block text-[7px]'
          } leading-none md:leading-tight font-bold font-display max-w-full ${
            space.price > 0 ? 'whitespace-nowrap truncate' : 'text-[6.5px] md:text-[7.5px] line-clamp-2'
          }`}
        >
          {space.shortName}
        </div>
      </div>

      {occupants.length > 0 && (
        <div className="flex flex-wrap justify-center items-center gap-[1px] max-w-full shrink-0 mt-auto">
          {occupants.map((p) => {
            const isActive =
              state.phase !== 'lobby' &&
              state.phase !== 'game_over' &&
              state.turnOrder[state.activePlayerIndex] === p.id;
            const clean = p.accentColor.replace('#', '');
            const lum =
              clean.length === 6
                ? (0.2126 * parseInt(clean.slice(0, 2), 16) +
                    0.7152 * parseInt(clean.slice(2, 4), 16) +
                    0.0722 * parseInt(clean.slice(4, 6), 16)) /
                  255
                : 0;
            const ink = lum > 0.56 ? '#111827' : '#FFFFFF';
            const chipSize =
              occupants.length >= 4
                ? 'w-[11px] h-[11px] text-[6px]'
                : 'w-3 h-3 text-[6.5px]';
            return (
              <span
                key={p.id}
                className={`inline-flex items-center justify-center ${chipSize} rounded-full font-black leading-none border shadow-sm shrink-0 overflow-hidden ${
                  isActive
                    ? 'border-[#FFFFFF] ring-1 ring-[#FFD600] z-10'
                    : 'border-[#FFFFFF]'
                }`}
                style={{ backgroundColor: p.accentColor, color: ink }}
                title={`${p.name}${isActive ? ' (Current Turn)' : ''}`}
              >
                {p.avatarDataUrl ? (
                  <img
                    src={p.avatarDataUrl}
                    alt={p.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getPlayerInitials(p.name)
                )}
              </span>
            );
          })}
        </div>
      )}

      {(space.price > 0 || Boolean(space.taxAmount) || space.level > 0) && (
        <div
          className={`${
            zoomed ? 'flex' : 'hidden md:flex'
          } items-center justify-between gap-0.5 w-full mt-auto`}
        >
          <span
            className={`${
              zoomLevel === 1 ? 'text-[6.5px]' : 'text-[7.5px]'
            } font-mono tabular-nums leading-none ${
              footer?.color === '#991B1B' ? 'text-[#991B1B] font-bold' : 'text-[#334155]'
            }`}
          >
            {footer?.label ?? ''}
          </span>
          {space.level > 0 && (
            <span className="text-[8px] font-mono font-bold px-0.5 rounded bg-[#181B22] text-[#D4A14A] leading-tight">
              {space.level === 5 ? 'HQ' : `${space.level}`}
            </span>
          )}
        </div>
      )}

      {owner && (
        <div
          className="absolute bottom-0 left-0 right-0 h-[4px] md:h-[5px]"
          style={{ backgroundColor: owner.accentColor }}
        />
      )}
    </button>
  );
}

export function Board2DFallback({
  state,
  debtHighlightIndices,
  selectedSpaceIndex = null,
  onSelectSpace,
}: Board2DFallbackProps) {
  const highlightSet = new Set(debtHighlightIndices);
  const [mobileZoomLevel, setMobileZoomLevel] = useState<0 | 1 | 2>(0);
  const mobileZoomed = mobileZoomLevel > 0;
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const cycleMobileZoom = () => {
    setMobileZoomLevel((z) => (z === 0 ? 1 : z === 1 ? 2 : 0));
  };

  const centerOnActivePlayer = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const activeId = state.turnOrder[state.activePlayerIndex];
    const active = state.players.find((p) => p.id === activeId);
    if (!active) return;
    const tileEl = scroller.querySelector(
      `[data-space-index="${active.position}"]`
    ) as HTMLElement | null;
    if (!tileEl) return;
    tileEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  }, [state.turnOrder, state.activePlayerIndex, state.players]);

  useEffect(() => {
    if (mobileZoomed) {
      const t = window.setTimeout(centerOnActivePlayer, 80);
      return () => window.clearTimeout(t);
    }
  }, [mobileZoomLevel, mobileZoomed, centerOnActivePlayer]);

  return (
    <div
      ref={scrollRef}
      data-testid="board-2d-view"
      className={`fixed inset-0 z-0 flex ${
        mobileZoomed ? 'items-start justify-start overflow-auto p-2 pt-32 pb-28' : 'items-center justify-center overflow-hidden p-1 sm:p-4 pb-24 md:pb-20 pt-24 md:pt-4'
      } bg-[#16191F] md:items-center md:justify-center md:overflow-hidden`}
    >
      <div
        className={`relative ${
          mobileZoomLevel === 2
            ? 'w-[220vw] max-w-none shrink-0 md:w-full md:max-w-[720px] md:shrink'
            : mobileZoomLevel === 1
              ? 'w-[160vw] max-w-none shrink-0 md:w-full md:max-w-[720px] md:shrink'
              : 'w-full max-w-[720px]'
        } aspect-square bg-[#262A32] p-[3px] md:p-2 rounded-lg md:rounded-xl border border-[#D4A14A]/50 shadow-2xl transition-[width] duration-200`}
      >
        <div className="grid grid-cols-11 grid-rows-11 gap-[1px] md:gap-[2px] w-full h-full">
          {state.spaces.map((space) => (
            <Tile2D
              key={space.index}
              space={space}
              state={state}
              highlighted={highlightSet.has(space.index)}
              selected={selectedSpaceIndex === space.index}
              zoomLevel={mobileZoomLevel}
              onClick={() => onSelectSpace(space.index)}
            />
          ))}

          {/* Center hub (double-tap on mobile cycles 1x -> 1.6x -> 2.2x -> 1x) */}
          <div
            onDoubleClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                cycleMobileZoom();
              }
            }}
            className="col-start-2 col-end-11 row-start-2 row-end-11 bg-[#B8D6B9] border border-[#B98827] flex flex-col items-center justify-center p-4 text-center select-none"
          >
            <div className="bg-[#DC2626] border-2 border-white px-5 py-2.5 rounded-lg shadow-md">
              <div className="font-display font-extrabold tracking-tight text-xl sm:text-3xl text-white">
                VIBEPOLY
              </div>
            </div>
            {state.lastDice && (
              <div className="mt-4 flex items-center gap-3">
                {state.lastDice.map((die, idx) => (
                  <div
                    key={idx}
                    className="w-10 h-10 rounded-lg bg-[#F8F5EE] border-2 border-[#181B22] flex items-center justify-center font-mono font-bold text-lg text-[#181B22] tabular-nums shadow"
                  >
                    {die}
                  </div>
                ))}
              </div>
            )}
            {state.houseRules.cashbackJackpot && (
              <div className="mt-3 text-xs font-mono text-[#246B44] font-semibold tabular-nums">
                Casino Pot: {formatCompactINR(state.cashbackPot)}
              </div>
            )}
            <div className="md:hidden mt-2 text-[10px] font-medium text-[#1E3A2A]/80">
              {mobileZoomed ? 'Scroll to pan' : 'Double-tap to zoom'}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile-only 2D Board Zoom & Focus Controls */}
      <div className="md:hidden fixed right-2.5 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-1.5 pointer-events-auto">
        <button
          type="button"
          onClick={cycleMobileZoom}
          aria-label={mobileZoomLevel === 2 ? 'Zoom out 2D board' : 'Zoom in 2D board'}
          className="flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#151920] border border-[#D4A14A]/50 text-[11px] font-semibold text-[#F2F4F7] shadow-xl cursor-pointer"
        >
          {mobileZoomLevel === 2 ? (
            <>
              <ZoomOut className="w-3.5 h-3.5 text-[#D4A14A]" />
              <span>1× Fit</span>
            </>
          ) : (
            <>
              <ZoomIn className="w-3.5 h-3.5 text-[#D4A14A]" />
              <span>{mobileZoomLevel === 0 ? '1.6×' : '2.2×'}</span>
            </>
          )}
        </button>
        {mobileZoomed && (
          <button
            type="button"
            onClick={centerOnActivePlayer}
            aria-label="Center on active player"
            className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-[#151920] border border-[#D4A14A]/50 text-[11px] font-semibold text-[#F2F4F7] shadow-xl cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#D4A14A]" />
            <span>Center</span>
          </button>
        )}
      </div>
    </div>
  );
}
