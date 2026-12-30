import { formatCompactINR } from '../game/currency';
import type { GameState, SpaceState } from '../game/types';
import { BrandLogo } from './BrandLogo';
import { SpecialTileArt } from './SpecialTileArt';

interface Board2DFallbackProps {
  state: GameState;
  debtHighlightIndices: number[];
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
  onClick,
}: {
  space: SpaceState;
  state: GameState;
  highlighted: boolean;
  onClick: () => void;
}) {
  const { row, col } = getGridCell(space.index);
  const owner = space.ownerId ? state.players.find((p) => p.id === space.ownerId) : null;
  const occupants = state.players.filter((p) => !p.bankrupt && p.position === space.index);

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        gridRow: row,
        gridColumn: col,
        boxShadow: owner ? `inset 0 0 0 2px ${owner.accentColor}` : undefined,
      }}
      className={`relative flex flex-col justify-between p-1.5 text-left bg-[#FFFFFF] text-[#111827] border transition-colors overflow-hidden cursor-pointer hover:z-10 hover:ring-2 hover:ring-[#D4A14A] ${
        highlighted
          ? 'border-[#F59E0B] ring-2 ring-[#F59E0B]'
          : owner
            ? 'border-[#111827]'
            : 'border-[#C9C2B3]'
      } ${space.mortgaged ? 'opacity-55' : ''}`}
      title={`${space.name}${space.price ? ` (${formatCompactINR(space.price)})` : ''}`}
    >
      {space.kind === 'property' ? (
        <div
          className="w-full h-1.5 rounded-[2px] shrink-0"
          style={{ backgroundColor: space.color }}
        />
      ) : (
        <div
          className="w-full h-1 rounded-[1px] shrink-0 opacity-75"
          style={{ backgroundColor: space.color }}
        />
      )}

      <div className="flex flex-col items-center justify-center gap-0.5 w-full px-0.5 my-auto min-w-0 text-center">
        {space.price > 0 ? (
          <BrandLogo spaceIndex={space.index} size={20} />
        ) : (
          <SpecialTileArt kind={space.kind} spaceIndex={space.index} size={22} />
        )}
        <div
          className={`leading-tight font-bold font-display max-w-full ${
            space.price > 0
              ? 'text-[7px] whitespace-nowrap truncate'
              : 'text-[7.5px] line-clamp-2'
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
                className={`inline-flex items-center justify-center ${chipSize} rounded-full font-black leading-none border shadow-sm shrink-0 ${
                  isActive
                    ? 'border-[#FFFFFF] ring-1 ring-[#FFD600] z-10'
                    : 'border-[#FFFFFF]'
                }`}
                style={{ backgroundColor: p.accentColor, color: ink }}
                title={`${p.name}${isActive ? ' (Current Turn)' : ''}`}
              >
                {(p.name.trim()[0] || '?').toUpperCase()}
              </span>
            );
          })}
        </div>
      )}

      {(space.price > 0 || Boolean(space.taxAmount) || space.level > 0) && (
        <div className="flex items-center justify-between gap-0.5 w-full mt-auto">
          <span className="text-[7.5px] font-mono tabular-nums text-[#475569] leading-none">
            {space.price > 0
              ? formatCompactINR(space.price)
              : space.taxAmount
                ? `-${formatCompactINR(space.taxAmount)}`
                : ''}
          </span>
          {space.level > 0 && (
            <span
              className="text-[8px] font-mono font-bold px-0.5 rounded bg-[#181B22] text-[#D4A14A] leading-tight"
            >
              {space.level === 5 ? 'HQ' : `${space.level}`}
            </span>
          )}
        </div>
      )}

      {owner && (
        <div
          className="absolute bottom-0 left-0 right-0 h-[5px]"
          style={{ backgroundColor: owner.accentColor }}
        />
      )}
    </button>
  );
}

export function Board2DFallback({
  state,
  debtHighlightIndices,
  onSelectSpace,
}: Board2DFallbackProps) {
  const highlightSet = new Set(debtHighlightIndices);

  return (
    <div
      data-testid="board-2d-view"
      className="fixed inset-0 z-0 flex items-center justify-center bg-[#16191F] p-2 sm:p-4 pb-20"
    >
      <div className="relative w-full max-w-[720px] aspect-square bg-[#262A32] p-2 rounded-xl border border-[#D4A14A]/50 shadow-2xl">
        <div className="grid grid-cols-11 grid-rows-11 gap-[2px] w-full h-full">
          {state.spaces.map((space) => (
            <Tile2D
              key={space.index}
              space={space}
              state={state}
              highlighted={highlightSet.has(space.index)}
              onClick={() => onSelectSpace(space.index)}
            />
          ))}

          {/* Center hub */}
          <div className="col-start-2 col-end-11 row-start-2 row-end-11 bg-[#B8D6B9] border border-[#B98827] flex flex-col items-center justify-center p-4 text-center select-none">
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
          </div>
        </div>
      </div>
    </div>
  );
}
