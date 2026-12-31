import { useState } from 'react';
import {
  Briefcase,
  Compass,
  Download,
  Eye,
  EyeOff,
  Layers,
  MoreHorizontal,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatCompactINR } from '../game/currency';
import { formatMoney, getActivePlayer } from '../game/rules';
import type { CameraPreset, GameState, GraphicsTier } from '../game/types';

interface BottomDockProps {
  state: GameState;
  isMyTurn: boolean;
  isAnimatingMove: boolean;
  diceStatusLabel: string | null;
  graphicsTier: GraphicsTier;
  cameraPreset: CameraPreset;
  autoFollowMove?: boolean;
  fastMode?: boolean;
  view2D: boolean;
  muted: boolean;
  hudHidden: boolean;
  actingPlayerCash?: number | null;
  pendingBadgeCount?: number;
  assetsOpen?: boolean;
  rosterOpen?: boolean;
  onToggleAssets?: () => void;
  onToggleRoster?: () => void;
  onRoll: () => void;
  onBuy: () => void;
  onDecline: () => void;
  onPayAuditFine: () => void;
  onUseWaiver: () => void;
  onOpenDebtModal: () => void;
  onSettleDebt: () => void;
  onToggleBirdEye: () => void;
  onToggleAutoFollow?: () => void;
  onToggleFastMode?: () => void;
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
  autoFollowMove = true,
  fastMode = false,
  view2D,
  muted,
  hudHidden,
  actingPlayerCash = null,
  pendingBadgeCount = 0,
  assetsOpen = false,
  rosterOpen = false,
  onToggleAssets,
  onToggleRoster,
  onRoll,
  onBuy,
  onDecline,
  onPayAuditFine,
  onUseWaiver,
  onOpenDebtModal,
  onSettleDebt,
  onToggleBirdEye,
  onToggleAutoFollow,
  onToggleFastMode,
  onCameraPreset,
  onGraphicsTier,
  onToggle2D,
  onToggleMute,
  onToggleHud,
  onExportJson,
  onImportJson,
}: BottomDockProps) {
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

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
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#151920]/94 border border-[#2D333D] text-xs font-semibold text-[#F2F4F7] hover:border-[#D4A14A] cursor-pointer pointer-events-auto"
      >
        <Eye className="w-3.5 h-3.5 text-[#D4A14A]" />
        <span>Show Controls (H)</span>
      </button>
    );
  }

  const showMobileSecondaryStrip =
    !diceStatusLabel &&
    !isAnimatingMove &&
    ((state.phase === 'rolling' && active?.inTaxAudit && isMyTurn) ||
      (state.phase === 'action' && pendingSpace && isMyTurn) ||
      (state.phase === 'debt' && state.debt));

  return (
    <>
      {/* Desktop & Landscape Tablet Single-Row Dock (UNCHANGED >= 768px) */}
      <div className="hidden md:flex fixed bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[96vw] items-center gap-2 px-3 py-2 rounded-xl bg-[#151920]/96 border border-[#2D333D] shadow-2xl pointer-events-auto overflow-x-auto">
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
                      ? state.doublesStreak >= 2
                        ? 'Roll Again! (3rd = Jail)'
                        : 'Roll Again! (Doubles)'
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
                ['dice', 'Dice'],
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
            {onToggleAutoFollow && (
              <button
                type="button"
                onClick={onToggleAutoFollow}
                title="Automatically zoom in & follow moving pieces in Overview mode"
                aria-pressed={autoFollowMove}
                className={`px-2 py-1.5 rounded-md text-[10px] font-bold border cursor-pointer whitespace-nowrap transition-colors ${
                  autoFollowMove
                    ? 'bg-[#1D352A] text-[#86EFAC] border-[#22C55E]/40'
                    : 'bg-[#212630] text-[#9DA5B4] border-[#2D333D] hover:text-[#F2F4F7]'
                }`}
              >
                Auto-Cam {autoFollowMove ? 'ON' : 'OFF'}
              </button>
            )}
          </div>
        )}

        {/* Performance Tier, 2D Toggle & Utilities */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleFastMode && (
            <button
              type="button"
              onClick={onToggleFastMode}
              title="Toggle faster animations & bot pacing (1× / 2×)"
              aria-pressed={fastMode}
              className={`px-2 py-1.5 rounded-md text-[11px] font-mono font-bold border cursor-pointer whitespace-nowrap transition-colors ${
                fastMode
                  ? 'bg-[#D4A14A]/20 text-[#FDE68A] border-[#D4A14A]/60'
                  : 'bg-[#212630] text-[#9DA5B4] border-[#2D333D] hover:text-[#F2F4F7]'
              }`}
            >
              {fastMode ? '2×' : '1×'}
            </button>
          )}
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

      {/* Mobile Two-Tier Bottom Dock (< 768px only) */}
      <div className="md:hidden fixed inset-x-0 bottom-0 z-30 pointer-events-none flex flex-col items-center gap-2 px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        {/* Mobile Tools Popover */}
        {mobileToolsOpen && (
          <div className="w-full max-w-[420px] rounded-2xl bg-[#151920]/98 border border-[#2D333D] shadow-2xl p-3 space-y-2.5 pointer-events-auto">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
              <span>View &amp; Tools</span>
              <button
                type="button"
                onClick={() => setMobileToolsOpen(false)}
                aria-label="Close mobile tools"
                className="p-1 rounded hover:bg-[#232833] text-[#CBD5E1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!view2D && (
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onToggleBirdEye();
                    setMobileToolsOpen(false);
                  }}
                  className={`flex items-center justify-center gap-1 min-h-[38px] px-1.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    cameraPreset === 'topdown'
                      ? 'bg-[#D4A14A] text-[#16191F] border-[#D4A14A]'
                      : 'bg-[#212630] text-[#F2F4F7] border-[#2D333D]'
                  }`}
                >
                  <Compass className="w-3 h-3 shrink-0" />
                  <span>Bird</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCameraPreset('overview');
                    setMobileToolsOpen(false);
                  }}
                  className={`min-h-[38px] px-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    cameraPreset === 'overview'
                      ? 'bg-[#2B3341] text-[#D4A14A] border-[#D4A14A]/50'
                      : 'bg-[#212630] text-[#CBD5E1] border-[#2D333D]'
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCameraPreset('follow');
                    setMobileToolsOpen(false);
                  }}
                  className={`min-h-[38px] px-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    cameraPreset === 'follow'
                      ? 'bg-[#2B3341] text-[#D4A14A] border-[#D4A14A]/50'
                      : 'bg-[#212630] text-[#CBD5E1] border-[#2D333D]'
                  }`}
                >
                  Follow
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCameraPreset('dice');
                    setMobileToolsOpen(false);
                  }}
                  className={`min-h-[38px] px-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    cameraPreset === 'dice'
                      ? 'bg-[#2B3341] text-[#D4A14A] border-[#D4A14A]/50'
                      : 'bg-[#212630] text-[#CBD5E1] border-[#2D333D]'
                  }`}
                >
                  Dice
                </button>
              </div>
            )}

            {!view2D && onToggleAutoFollow && (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={onToggleAutoFollow}
                  aria-pressed={autoFollowMove}
                  className={`flex-1 min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    autoFollowMove
                      ? 'bg-[#1D352A] text-[#86EFAC] border-[#22C55E]/45'
                      : 'bg-[#212630] text-[#9DA5B4] border-[#2D333D]'
                  }`}
                >
                  Auto-Follow: {autoFollowMove ? 'ON' : 'OFF'}
                </button>
                {onToggleFastMode && (
                  <button
                    type="button"
                    onClick={onToggleFastMode}
                    aria-pressed={fastMode}
                    className={`min-w-[78px] min-h-[36px] px-2.5 rounded-lg text-[11px] font-mono font-bold border cursor-pointer ${
                      fastMode
                        ? 'bg-[#D4A14A]/20 text-[#FDE68A] border-[#D4A14A]/60'
                        : 'bg-[#212630] text-[#9DA5B4] border-[#2D333D]'
                    }`}
                  >
                    Speed {fastMode ? '2×' : '1×'}
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onToggle2D();
                  setMobileToolsOpen(false);
                }}
                className={`flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg text-xs font-semibold border cursor-pointer ${
                  view2D
                    ? 'bg-[#D4A14A] text-[#16191F] border-[#D4A14A]'
                    : 'bg-[#212630] text-[#F2F4F7] border-[#2D333D]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{view2D ? '3D Board' : '2D Board'}</span>
              </button>

              {!view2D ? (
                <select
                  aria-label="Mobile graphics quality tier"
                  value={graphicsTier}
                  onChange={(e) => onGraphicsTier(e.target.value as GraphicsTier)}
                  className="min-h-[40px] bg-[#212630] border border-[#2D333D] rounded-lg px-2.5 text-xs text-[#F2F4F7]"
                >
                  <option value="auto">Graphics: Auto</option>
                  <option value="high">Graphics: High</option>
                  <option value="balanced">Graphics: Balanced</option>
                  <option value="eco">Graphics: Eco</option>
                </select>
              ) : (
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg text-xs font-semibold bg-[#212630] border border-[#2D333D] text-[#F2F4F7] cursor-pointer"
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{muted ? 'Unmute' : 'Mute'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {!view2D && (
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg text-[10px] font-medium bg-[#212630] border border-[#2D333D] text-[#CBD5E1] cursor-pointer"
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{muted ? 'Sound' : 'Mute'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onExportJson();
                  setMobileToolsOpen(false);
                }}
                className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg text-[10px] font-medium bg-[#212630] border border-[#2D333D] text-[#CBD5E1] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <label className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg text-[10px] font-medium bg-[#212630] border border-[#2D333D] text-[#CBD5E1] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Load</span>
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportJson(f);
                    e.target.value = '';
                    setMobileToolsOpen(false);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  onToggleHud();
                }}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg text-[10px] font-medium bg-[#212630] border border-[#2D333D] text-[#CBD5E1] cursor-pointer ${
                  view2D ? 'col-span-2' : ''
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Hide HUD</span>
              </button>
            </div>
          </div>
        )}

        {/* Secondary Contextual Action Strip (Buy / Auction, Bail / Pass, Pay / Debt) */}
        {showMobileSecondaryStrip && (
          <div className="w-full max-w-[420px] flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#151920]/96 border border-[#D4A14A]/50 shadow-xl pointer-events-auto">
            {state.phase === 'rolling' && active?.inTaxAudit && isMyTurn && (
              <>
                <button
                  type="button"
                  disabled={active.cash < 500}
                  onClick={onPayAuditFine}
                  className="flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold bg-[#262C37] text-[#F2F4F7] disabled:opacity-40 cursor-pointer"
                >
                  Bail {formatMoney(500)}
                </button>
                {active.waiverCards > 0 && (
                  <button
                    type="button"
                    onClick={onUseWaiver}
                    className="flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white cursor-pointer"
                  >
                    Jail Pass
                  </button>
                )}
              </>
            )}

            {state.phase === 'action' && pendingSpace && isMyTurn && (
              <>
                <button
                  type="button"
                  disabled={!canAffordBuy}
                  onClick={onBuy}
                  className="flex-[1.5] min-h-[42px] px-3 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] disabled:opacity-40 cursor-pointer truncate"
                >
                  Buy {pendingSpace.shortName} {formatMoney(pendingSpace.price)}
                </button>
                <button
                  type="button"
                  onClick={onDecline}
                  className="flex-1 min-h-[42px] px-3 rounded-lg text-xs font-semibold bg-[#262C37] text-[#F2F4F7] cursor-pointer"
                >
                  {state.houseRules.auctionsEnabled ? 'Auction' : 'Pass'}
                </button>
              </>
            )}

            {state.phase === 'debt' && state.debt && (
              <>
                <button
                  type="button"
                  disabled={!canSettleDebt || !isMyTurn}
                  onClick={onSettleDebt}
                  className="flex-1 min-h-[42px] px-3 rounded-lg text-xs font-bold bg-[#2E8555] text-white disabled:opacity-40 cursor-pointer"
                >
                  Pay {formatMoney(state.debt.amount)}
                </button>
                <button
                  type="button"
                  onClick={onOpenDebtModal}
                  className="flex-1 min-h-[42px] px-3 rounded-lg text-xs font-semibold bg-[#7F1D1D] text-[#FEE2E2] cursor-pointer"
                >
                  Settle Debt
                </button>
              </>
            )}
          </div>
        )}

        {/* Primary Zero-Overflow Mobile Action Bar */}
        <div className="w-full max-w-[420px] flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#151920]/96 border border-[#2D333D] shadow-2xl pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              setMobileToolsOpen(false);
              onToggleAssets?.();
            }}
            aria-label="Toggle Assets sheet"
            className={`flex flex-col items-center justify-center min-w-[66px] min-h-[44px] px-2 rounded-xl border text-[10px] font-semibold cursor-pointer shrink-0 ${
              assetsOpen
                ? 'bg-[#262C38] border-[#D4A14A] text-[#F2F4F7]'
                : 'bg-[#1D222C] border-[#2D333D] text-[#CBD5E1]'
            }`}
          >
            <div className="flex items-center gap-1">
              <Briefcase className="w-3.5 h-3.5 text-[#D4A14A]" />
              <span>Assets</span>
            </div>
            {actingPlayerCash !== null && (
              <span className="font-mono text-[10px] text-[#F2F4F7] tabular-nums leading-tight">
                {formatCompactINR(actingPlayerCash)}
              </span>
            )}
          </button>

          {/* Center Primary CTA */}
          <div className="flex-1 min-w-0">
            {diceStatusLabel ? (
              <div className="min-h-[44px] flex items-center justify-center rounded-xl bg-[#1D222C] border border-[#D4A14A]/40 px-2 text-xs font-mono text-[#D4A14A] truncate">
                {diceStatusLabel}
              </div>
            ) : isAnimatingMove ? (
              <div className="min-h-[44px] flex items-center justify-center rounded-xl bg-[#1D222C] border border-[#2D333D] px-2 text-xs font-mono text-[#D4A14A]">
                Moving…
              </div>
            ) : state.phase === 'rolling' ? (
              <button
                type="button"
                disabled={!isMyTurn}
                onClick={onRoll}
                className="w-full min-h-[44px] px-3 rounded-xl text-xs font-extrabold bg-[#D4A14A] text-[#16191F] disabled:opacity-40 cursor-pointer truncate"
              >
                {isMyTurn
                  ? active?.inTaxAudit
                    ? 'Roll Doubles'
                    : state.doublesStreak > 0 && state.lastDice && state.lastDice[0] === state.lastDice[1]
                      ? 'Roll Again!'
                      : 'Roll Dice'
                  : `Wait (${active?.name})`}
              </button>
            ) : state.phase === 'debt' && state.debt ? (
              <button
                type="button"
                onClick={onOpenDebtModal}
                className="w-full min-h-[44px] px-3 rounded-xl text-xs font-bold bg-[#7F1D1D] text-[#FEE2E2] cursor-pointer truncate"
              >
                Debt {formatCompactINR(state.debt.amount)}
              </button>
            ) : state.phase === 'action' && pendingSpace && isMyTurn ? (
              <button
                type="button"
                disabled={!canAffordBuy}
                onClick={onBuy}
                className="w-full min-h-[44px] px-3 rounded-xl text-xs font-extrabold bg-[#D4A14A] text-[#16191F] disabled:opacity-40 cursor-pointer truncate"
              >
                Buy {pendingSpace.shortName}
              </button>
            ) : (
              <div className="min-h-[44px] flex items-center justify-center rounded-xl bg-[#1D222C] border border-[#2D333D] px-2 text-[11px] font-mono text-[#9DA5B4] truncate">
                {state.pendingCasinoPlayerId
                  ? 'Casino turn…'
                  : state.activeCard
                    ? 'Resolving card…'
                    : `${active?.name ?? 'Player'}'s turn`}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileToolsOpen(false);
              onToggleRoster?.();
            }}
            aria-label="Toggle Players sheet"
            className={`relative flex flex-col items-center justify-center min-w-[60px] min-h-[44px] px-2 rounded-xl border text-[10px] font-semibold cursor-pointer shrink-0 ${
              rosterOpen
                ? 'bg-[#262C38] border-[#D4A14A] text-[#F2F4F7]'
                : 'bg-[#1D222C] border-[#2D333D] text-[#CBD5E1]'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#D4A14A]" />
            <span>Players</span>
            {pendingBadgeCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#D4A14A] text-[#16191F] font-mono text-[9px] font-bold flex items-center justify-center">
                {pendingBadgeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !mobileToolsOpen;
              setMobileToolsOpen(next);
              if (next) {
                if (assetsOpen) onToggleAssets?.();
                if (rosterOpen) onToggleRoster?.();
              }
            }}
            aria-label="More view and game controls"
            className={`flex items-center justify-center w-[42px] min-h-[44px] rounded-xl border cursor-pointer shrink-0 ${
              mobileToolsOpen
                ? 'bg-[#262C38] border-[#D4A14A] text-[#D4A14A]'
                : 'bg-[#1D222C] border-[#2D333D] text-[#CBD5E1]'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}
