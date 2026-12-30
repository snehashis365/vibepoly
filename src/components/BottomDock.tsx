import {
  Compass,
  Download,
  Eye,
  EyeOff,
  Layers,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatMoney, getActivePlayer } from '../game/rules';
import type { CameraPreset, GameState, GraphicsTier } from '../game/types';

interface BottomDockProps {
  state: GameState;
  isMyTurn: boolean;
  isAnimatingMove: boolean;
  diceStatusLabel: string | null;
  graphicsTier: GraphicsTier;
  cameraPreset: CameraPreset;
  view2D: boolean;
  muted: boolean;
  hudHidden: boolean;
  onRoll: () => void;
  onBuy: () => void;
  onDecline: () => void;
  onPayAuditFine: () => void;
  onUseWaiver: () => void;
  onOpenDebtModal: () => void;
  onSettleDebt: () => void;
  onToggleBirdEye: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onGraphicsTier: (tier: GraphicsTier) => void;
  onToggle2D: () => void;
  onToggleMute: () => void;
  onToggleHud: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
}

export function BottomDock({
  state,
  isMyTurn,
  isAnimatingMove,
  diceStatusLabel,
  graphicsTier,
  cameraPreset,
  view2D,
  muted,
  hudHidden,
  onRoll,
  onBuy,
  onDecline,
  onPayAuditFine,
  onUseWaiver,
  onOpenDebtModal,
  onSettleDebt,
  onToggleBirdEye,
  onCameraPreset,
  onGraphicsTier,
  onToggle2D,
  onToggleMute,
  onToggleHud,
  onExportJson,
  onImportJson,
}: BottomDockProps) {
  const active = getActivePlayer(state);
  const pendingSpace =
    state.pendingBuySpaceIndex !== null ? state.spaces[state.pendingBuySpaceIndex] : null;
  const canAffordBuy = !!(active && pendingSpace && active.cash >= pendingSpace.price);
  const canSettleDebt = !!(active && state.debt && active.cash >= state.debt.amount);

  if (hudHidden) {
    return (
      <button
        type="button"
        onClick={onToggleHud}
        aria-label="Show HUD controls"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#151920]/94 border border-[#2D333D] text-xs font-semibold text-[#F2F4F7] hover:border-[#D4A14A] cursor-pointer pointer-events-auto"
      >
        <Eye className="w-3.5 h-3.5 text-[#D4A14A]" />
        <span>Show Controls (H)</span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[96vw] flex items-center gap-2 px-3 py-2 rounded-xl bg-[#151920]/96 border border-[#2D333D] shadow-2xl pointer-events-auto overflow-x-auto">
      {/* Contextual Turn Actions */}
      <div className="flex items-center gap-1.5 pr-2 border-r border-[#2D333D] shrink-0">
        {diceStatusLabel && (
          <span className="text-xs font-mono text-[#D4A14A] px-2 whitespace-nowrap">
            {diceStatusLabel}
          </span>
        )}

        {!diceStatusLabel && isAnimatingMove && (
          <span className="text-xs font-mono text-[#D4A14A] px-2.5 py-1.5 whitespace-nowrap">
            Moving…
          </span>
        )}

        {!diceStatusLabel && !isAnimatingMove && state.phase === 'rolling' && (
          <>
            {active?.inTaxAudit && isMyTurn && (
              <>
                <button
                  type="button"
                  disabled={active.cash < 500}
                  onClick={onPayAuditFine}
                  className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#262C37] text-[#F2F4F7] hover:bg-[#323A49] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Bail {formatMoney(500)}
                </button>
                {active.waiverCards > 0 && (
                  <button
                    type="button"
                    onClick={onUseWaiver}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white hover:bg-[#2563EB] cursor-pointer whitespace-nowrap"
                  >
                    Jail Pass
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              disabled={!isMyTurn}
              onClick={onRoll}
              className="px-4 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {isMyTurn
                ? active?.inTaxAudit
                  ? 'Roll Doubles'
                  : state.doublesStreak > 0 && state.lastDice && state.lastDice[0] === state.lastDice[1]
                    ? 'Roll Again!'
                    : 'Roll Dice'
                : `Waiting (${active?.name})`}
            </button>
          </>
        )}

        {!diceStatusLabel && !isAnimatingMove && state.phase === 'action' && pendingSpace && isMyTurn && (
          <>
            <button
              type="button"
              disabled={!canAffordBuy}
              onClick={onBuy}
              className="px-3.5 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              Buy {pendingSpace.shortName} {formatMoney(pendingSpace.price)}
            </button>
            <button
              type="button"
              onClick={onDecline}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#262C37] text-[#F2F4F7] hover:bg-[#323A49] cursor-pointer whitespace-nowrap"
            >
              {state.houseRules.auctionsEnabled ? 'Auction' : 'Pass'}
            </button>
          </>
        )}

        {!diceStatusLabel && !isAnimatingMove && state.phase === 'action' && !pendingSpace && (
          <span className="text-xs font-mono text-[#9DA5B4] px-2.5 py-1.5 whitespace-nowrap">
            {state.pendingCasinoPlayerId
              ? `${active?.name ?? 'Player'} at Casino…`
              : state.activeCard
                ? 'Resolving card…'
                : `${active?.name ?? 'Player'}'s turn`}
          </span>
        )}

        {!isAnimatingMove && state.phase === 'debt' && state.debt && (
          <>
            <button
              type="button"
              disabled={!canSettleDebt || !isMyTurn}
              onClick={onSettleDebt}
              className="px-3.5 py-2 rounded-lg text-xs font-bold bg-[#2E8555] text-white hover:bg-[#256D46] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              Pay {formatMoney(state.debt.amount)}
            </button>
            <button
              type="button"
              onClick={onOpenDebtModal}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#7F1D1D] text-[#FEE2E2] hover:bg-[#991B1B] cursor-pointer whitespace-nowrap"
            >
              Settle Debt
            </button>
          </>
        )}
      </div>

      {/* Camera Presets + One-click Bird's-Eye Toggle */}
      {!view2D && (
        <div className="flex items-center gap-1 pr-2 border-r border-[#2D333D] shrink-0">
          <button
            type="button"
            onClick={onToggleBirdEye}
            aria-label={cameraPreset === 'topdown' ? 'Exit bird-eye view' : 'Switch to bird-eye view'}
            title="Quick Bird's-Eye overhead view of all 40 spaces"
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-bold border cursor-pointer whitespace-nowrap transition-colors ${
              cameraPreset === 'topdown'
                ? 'bg-[#D4A14A] text-[#16191F] border-[#D4A14A]'
                : 'bg-[#212630] text-[#F2F4F7] border-[#D4A14A]/40 hover:border-[#D4A14A]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Bird&apos;s-Eye</span>
          </button>
          {(
            [
              ['overview', 'Overview'],
              ['follow', 'Follow'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onCameraPreset(id)}
              className={`px-2 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                cameraPreset === id
                  ? 'bg-[#2B3341] text-[#D4A14A]'
                  : 'text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Performance Tier, 2D Toggle & Utilities */}
      <div className="flex items-center gap-1.5 shrink-0">
        {!view2D && (
          <select
            aria-label="Graphics quality tier"
            value={graphicsTier}
            onChange={(e) => onGraphicsTier(e.target.value as GraphicsTier)}
            className="bg-[#212630] border border-[#2D333D] rounded-md px-2 py-1.5 text-[11px] text-[#CBD5E1] cursor-pointer"
          >
            <option value="auto">Auto</option>
            <option value="high">High</option>
            <option value="balanced">Balanced</option>
            <option value="eco">Eco</option>
          </select>
        )}

        <button
          type="button"
          onClick={onToggle2D}
          aria-label={view2D ? 'Switch to 3D view' : 'Switch to 2D board view'}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border cursor-pointer whitespace-nowrap ${
            view2D
              ? 'bg-[#D4A14A] text-[#16191F] border-[#D4A14A]'
              : 'bg-[#212630] text-[#CBD5E1] border-[#2D333D] hover:text-[#F2F4F7]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{view2D ? '3D' : '2D'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          title={muted ? 'Unmute' : 'Mute'}
          className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630] cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onExportJson}
          aria-label="Export save JSON"
          title="Export Save JSON"
          className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630] cursor-pointer"
        >
          <Download className="w-4 h-4" />
        </button>

        <label
          title="Import Save JSON"
          aria-label="Import save JSON"
          className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630] cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportJson(f);
              e.target.value = '';
            }}
          />
        </label>

        <button
          type="button"
          onClick={onToggleHud}
          aria-label="Hide HUD controls"
          title="Hide HUD (H)"
          className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630] cursor-pointer"
        >
          <EyeOff className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
