import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  Copy,
  Home,
  Layers,
  LayoutGrid,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SOUNDBOARD_CLIPS, SOUNDBOARD_COOLDOWN_MS } from '../../game/soundboardData';
import { Uno3DStage } from '../../three/Uno3DStage';
import { isWildCard } from '../../uno/deck';
import {
  UNO_COLORS,
  type UnoAction,
  type UnoCard as UnoCardType,
  type UnoClientView,
  type UnoColor,
  type UnoLogEvent,
} from '../../uno/types';
import { UNO_COLOR_HEX } from './UnoCard';

export interface UnoAnimPacket {
  seq: number;
  view: UnoClientView;
  events: UnoLogEvent[];
}

interface UnoTable3DProps {
  state: UnoClientView;
  packet: UnoAnimPacket | null;
  viewerId: string;
  onAction: (action: UnoAction) => void;
  onLeave: () => void;
  onSendSound: (soundId: string) => void;
  onStepStart: (events: UnoLogEvent[]) => void;
  muted: boolean;
  onToggleMute: () => void;
  onSwitchTo2D: () => void;
  onWebGLFallback: () => void;
  connectionStatus: string;
  latestToast: string | null;
}

const COLOR_LABELS: Record<UnoColor, string> = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
};

export const UnoTable3D: React.FC<UnoTable3DProps> = ({
  state,
  packet,
  viewerId,
  onAction,
  onLeave,
  onSendSound,
  onStepStart,
  muted,
  onToggleMute,
  onSwitchTo2D,
  onWebGLFallback,
  connectionStatus,
  latestToast,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Uno3DStage | null>(null);
  const [displayState, setDisplayState] = useState<UnoClientView>(state);
  const [isAnimating, setIsAnimating] = useState(false);
  const [pickingWildCardId, setPickingWildCardId] = useState<string | null>(null);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [soundCooldownUntil, setSoundCooldownUntil] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastPacketSeqRef = useRef(-1);

  const callbacksRef = useRef({ onAction, viewerId, onWebGLFallback, onStepStart });
  callbacksRef.current = { onAction, viewerId, onWebGLFallback, onStepStart };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let stage: Uno3DStage | null = null;
    try {
      stage = new Uno3DStage(el, {
        onPlayCard: (card: UnoCardType) => {
          if (isWildCard(card)) {
            setPickingWildCardId(card.id);
            return;
          }
          callbacksRef.current.onAction({
            type: 'PLAY_CARD',
            playerId: callbacksRef.current.viewerId,
            cardId: card.id,
          });
        },
        onDrawCard: () => {
          callbacksRef.current.onAction({
            type: 'DRAW_CARD',
            playerId: callbacksRef.current.viewerId,
          });
        },
        onWebGLContextLost: () => {
          callbacksRef.current.onWebGLFallback();
        },
      });
      stageRef.current = stage;
      const initialView = packet?.view ?? state;
      const initialEvents = packet?.events ?? [];
      lastPacketSeqRef.current = packet?.seq ?? -1;
      stage.enqueueStep(
        {
          view: initialView,
          events: initialEvents,
          onStart: () => {
            if (initialEvents.length > 0) callbacksRef.current.onStepStart(initialEvents);
          },
          onComplete: () => {
            setDisplayState(initialView);
            setIsAnimating(false);
          },
        },
        viewerId
      );
    } catch {
      onWebGLFallback();
    }

    return () => {
      stage?.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (packet && packet.seq !== lastPacketSeqRef.current) {
      lastPacketSeqRef.current = packet.seq;
      const stepView = packet.view;
      const stepEvents = packet.events;
      stage.enqueueStep(
        {
          view: stepView,
          events: stepEvents,
          onStart: () => {
            setIsAnimating(true);
            if (stepEvents.length > 0) callbacksRef.current.onStepStart(stepEvents);
          },
          onComplete: () => {
            setDisplayState(stepView);
            setIsAnimating(false);
          },
        },
        viewerId
      );
    } else if (!packet) {
      stage.enqueueStep(
        {
          view: state,
          events: [],
          onComplete: () => {
            setDisplayState(state);
            setIsAnimating(false);
          },
        },
        viewerId
      );
    }
  }, [packet, state, viewerId]);

  useEffect(() => {
    stageRef.current?.setSelectedWildCard(pickingWildCardId);
  }, [pickingWildCardId]);

  useEffect(() => {
    if (!state.turnDeadline) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [state.turnDeadline]);

  const view = displayState;
  const activePlayerId = view.turnOrder[view.activePlayerIndex] ?? null;
  const isMyTurn =
    !isAnimating &&
    (view.phase === 'playing' || view.phase === 'choosing_initial_color') &&
    activePlayerId === viewerId;
  const me = view.players.find((p) => p.id === viewerId) ?? null;
  const isHost = Boolean(me?.isHost);
  const remainingSec = view.turnDeadline
    ? Math.max(0, Math.ceil((view.turnDeadline - nowMs) / 1000))
    : null;

  const canChallenge = Boolean(
    isMyTurn && view.pendingChallenge && view.pendingChallenge.victimId === viewerId
  );
  const canSayUno = Boolean(
    !isAnimating &&
      view.phase === 'playing' &&
      view.rules.unoCallEnabled &&
      me &&
      !me.saidUno &&
      (me.handCount === 1 || (isMyTurn && me.handCount === 2))
  );
  const catchTarget =
    !isAnimating && view.unoCatchTargetId
      ? view.players.find((p) => p.id === view.unoCatchTargetId && p.id !== viewerId) ?? null
      : null;

  const needsColorPicker =
    pickingWildCardId !== null || (view.phase === 'choosing_initial_color' && isMyTurn);

  const handlePickColor = (color: UnoColor) => {
    if (view.phase === 'choosing_initial_color' && isMyTurn) {
      onAction({ type: 'CHOOSE_INITIAL_COLOR', playerId: viewerId, color });
      return;
    }
    if (pickingWildCardId) {
      onAction({
        type: 'PLAY_CARD',
        playerId: viewerId,
        cardId: pickingWildCardId,
        chosenColor: color,
      });
      setPickingWildCardId(null);
    }
  };

  const copyRoomLink = () => {
    const url = `${window.location.origin}${window.location.pathname}#uno=${encodeURIComponent(view.roomId)}`;
    void navigator.clipboard?.writeText(url);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const activeHex = UNO_COLOR_HEX[view.activeColor];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#11151d] select-none">
      {/* Fullscreen Three.js Canvas */}
      <div ref={mountRef} className="absolute inset-0" />

      {/* Top HUD Bar */}
      <header className="relative z-20 flex items-center justify-between px-3 sm:px-5 py-2.5 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onLeave}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141820]/85 hover:bg-[#1e2430] border border-white/12 text-xs font-medium text-slate-200 backdrop-blur-md transition"
          >
            <Home size={14} />
            <span className="hidden sm:inline">Leave</span>
          </button>
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#141820]/85 border border-white/12 backdrop-blur-md">
            <span className="font-display font-black italic tracking-tight text-base text-[#f6c416] drop-shadow-[0_1px_0_#e53935]">
              UNO
            </span>
            <button
              type="button"
              onClick={copyRoomLink}
              className="flex items-center gap-1 text-[11px] font-mono text-slate-300 hover:text-white"
              title="Copy invite link"
            >
              <span>{view.roomId}</span>
              {copiedCode ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            </button>
          </div>
          <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-[#141820]/85 border backdrop-blur-md"
            style={{ borderColor: `${activeHex}aa`, color: activeHex }}
          >
            <span className="w-2 h-2 rounded-full" style={{ background: activeHex }} />
            {COLOR_LABELS[view.activeColor]}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          {/* 3D / 2D Toggle */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#141820]/85 border border-white/12 backdrop-blur-md">
            <button
              type="button"
              className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-amber-400 text-slate-950"
            >
              <Box size={12} /> 3D
            </button>
            <button
              type="button"
              onClick={onSwitchTo2D}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-300 hover:text-white transition"
            >
              <LayoutGrid size={12} /> 2D
            </button>
          </div>

          <button
            type="button"
            onClick={() => stageRef.current?.resetCamera()}
            className="p-2 rounded-lg bg-[#141820]/85 hover:bg-[#1e2430] border border-white/12 text-slate-200 backdrop-blur-md transition"
            title="Reset camera"
          >
            <RotateCcw size={14} />
          </button>

          <button
            type="button"
            onClick={() => setShowSoundboard((v) => !v)}
            className={[
              'p-2 rounded-lg border backdrop-blur-md transition',
              showSoundboard
                ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                : 'bg-[#141820]/85 hover:bg-[#1e2430] border-white/12 text-slate-200',
            ].join(' ')}
            title="Soundboard"
          >
            <Volume2 size={14} />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="p-2 rounded-lg bg-[#141820]/85 hover:bg-[#1e2430] border border-white/12 text-slate-200 backdrop-blur-md transition"
            title={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX size={14} className="text-rose-400" /> : <Sparkles size={14} className="text-amber-300" />}
          </button>

          <span
            className={[
              'hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border backdrop-blur-md',
              connectionStatus === 'connected' || view.players.some((p) => p.isBot)
                ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-200',
            ].join(' ')}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {connectionStatus === 'connected'
              ? 'Live'
              : view.players.every((p) => p.isBot || p.id === viewerId)
                ? 'Solo'
                : connectionStatus}
          </span>
        </div>
      </header>

      {/* Soundboard popover */}
      {showSoundboard && (
        <div className="absolute right-3 top-14 z-40 w-80 max-w-[92vw] vp-modal-in">
          <div className="rounded-2xl bg-[#181c24]/95 border border-white/15 shadow-2xl overflow-hidden backdrop-blur-md">
            <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
              <span className="text-xs font-semibold text-slate-200">Soundboard</span>
              <button
                type="button"
                onClick={() => setShowSoundboard(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-2.5 max-h-72 overflow-y-auto vp-scroll grid grid-cols-2 gap-1.5">
              {SOUNDBOARD_CLIPS.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  disabled={soundCooldownUntil > nowMs}
                  onClick={() => {
                    onSendSound(clip.id);
                    setSoundCooldownUntil(Date.now() + SOUNDBOARD_COOLDOWN_MS);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-amber-500/20 disabled:opacity-45 border border-white/10 text-[11px] font-medium text-slate-200 text-left truncate transition"
                >
                  {clip.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Pending draw stack + Toast floating just below top bar */}
      <div className="relative z-20 flex flex-col items-center gap-1.5 pointer-events-none mt-1">
        {view.pendingDraw > 0 && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-600/95 text-white text-xs font-black shadow-lg animate-bounce">
            <Layers size={13} />
            <span>+{view.pendingDraw} PENALTY STACK</span>
          </div>
        )}
        {latestToast && (
          <div className="px-3.5 py-1 rounded-full bg-[#141820]/90 border border-white/15 text-xs font-medium text-slate-100 shadow-lg backdrop-blur-md vp-modal-in">
            {latestToast}
          </div>
        )}
      </div>

      {/* Bottom Floating Controls (does not block 3D held hand) */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center justify-center flex-wrap gap-2 px-3 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          {isMyTurn && !view.drawnCardId && view.phase === 'playing' && !canChallenge && (
            <button
              type="button"
              onClick={() => onAction({ type: 'DRAW_CARD', playerId: viewerId })}
              className="px-4 py-1.5 rounded-full bg-[#181c24]/90 hover:bg-[#242b38] border border-amber-300/50 text-amber-200 text-xs font-bold backdrop-blur-md shadow-lg transition active:scale-95"
            >
              {view.pendingDraw > 0 ? `Take +${view.pendingDraw}` : 'Draw Card'}
              {remainingSec !== null && <span className="ml-1.5 tabular-nums opacity-80">{remainingSec}s</span>}
            </button>
          )}

          {canChallenge && view.pendingChallenge && (
            <>
              <button
                type="button"
                onClick={() => onAction({ type: 'CHALLENGE_WILD4', playerId: viewerId })}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-black uppercase tracking-wide shadow-lg transition active:scale-95"
              >
                <ShieldAlert size={14} /> Challenge {view.pendingChallenge.offenderName}!
              </button>
              <button
                type="button"
                onClick={() => onAction({ type: 'ACCEPT_WILD4', playerId: viewerId })}
                className="px-4 py-1.5 rounded-full bg-[#181c24]/90 hover:bg-white/15 text-white text-xs font-bold border border-white/20 backdrop-blur-md transition active:scale-95"
              >
                Accept +4
              </button>
            </>
          )}

          {isMyTurn && view.drawnCardId && (
            <button
              type="button"
              onClick={() => onAction({ type: 'PASS_TURN', playerId: viewerId })}
              className="px-4 py-1.5 rounded-full bg-slate-700/95 hover:bg-slate-600 text-white text-xs font-bold border border-white/20 backdrop-blur-md shadow-lg transition active:scale-95"
            >
              Keep card &amp; Pass
            </button>
          )}

          {canSayUno && (
            <button
              type="button"
              onClick={() => onAction({ type: 'SAY_UNO', playerId: viewerId })}
              className="px-5 py-1.5 rounded-full bg-[#f6c416] hover:bg-yellow-300 text-slate-950 text-xs font-black italic uppercase tracking-wider shadow-[0_0_20px_rgba(246,196,22,0.65)] animate-pulse transition active:scale-95"
            >
              UNO!
            </button>
          )}

          {catchTarget && (
            <button
              type="button"
              onClick={() =>
                onAction({ type: 'CATCH_UNO', playerId: viewerId, targetId: catchTarget.id })
              }
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-xs font-black uppercase tracking-wide shadow-[0_0_20px_rgba(244,63,94,0.55)] animate-bounce transition active:scale-95"
            >
              <AlertTriangle size={14} /> Catch {catchTarget.name}! (+2)
            </button>
          )}

          {!isMyTurn && !isAnimating && activePlayerId && view.phase === 'playing' && (
            <div className="px-3.5 py-1.5 rounded-full bg-[#141820]/85 border border-white/12 text-xs text-slate-300 backdrop-blur-md">
              <span className="font-semibold text-white">
                {view.players.find((p) => p.id === activePlayerId)?.name ?? 'Player'}
              </span>
              &apos;s turn
            </div>
          )}
        </div>
      </div>

      {/* Wild Color Picker */}
      {needsColorPicker && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
          <div className="rounded-3xl bg-[#181c24]/95 border border-white/15 p-5 shadow-2xl vp-modal-in">
            <div className="flex items-center justify-between mb-3 gap-6">
              <h3 className="font-display font-bold text-base text-white">Choose active color</h3>
              {pickingWildCardId && (
                <button
                  type="button"
                  onClick={() => setPickingWildCardId(null)}
                  className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 w-56">
              {UNO_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handlePickColor(c)}
                  className="h-20 rounded-2xl border-2 border-white/80 font-black text-white text-sm uppercase tracking-wider shadow-lg transition hover:scale-105 active:scale-95"
                  style={{ background: UNO_COLOR_HEX[c] }}
                >
                  {COLOR_LABELS[c]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Round Over / Game Over Overlay */}
      {!isAnimating &&
        (view.phase === 'round_over' || view.phase === 'game_over') &&
        view.lastRoundSummary && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#181c24] border border-amber-300/30 p-6 shadow-2xl vp-modal-in">
            <div className="flex flex-col items-center text-center mb-5">
              <div className="w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center mb-3">
                <Trophy size={28} className="text-amber-300" />
              </div>
              <h2 className="font-display font-black text-2xl text-white">
                {view.phase === 'game_over'
                  ? `${view.lastRoundSummary.winnerName} Wins!`
                  : `Round ${view.roundNumber} Complete`}
              </h2>
              {view.rules.scoreTarget > 0 && (
                <p className="text-xs text-amber-200 mt-1">
                  +{view.lastRoundSummary.pointsAwarded} points awarded to{' '}
                  {view.lastRoundSummary.winnerName}
                </p>
              )}
            </div>

            <div className="space-y-1.5 mb-6 max-h-56 overflow-y-auto vp-scroll">
              {[...view.players]
                .sort((a, b) => b.score - a.score)
                .map((p) => (
                  <div
                    key={p.id}
                    className={[
                      'flex items-center justify-between px-3 py-2 rounded-xl border text-xs',
                      p.id === view.lastRoundSummary?.winnerId
                        ? 'bg-amber-400/15 border-amber-300/40 text-amber-100'
                        : 'bg-white/5 border-white/10 text-slate-200',
                    ].join(' ')}
                  >
                    <span className="font-semibold flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ background: p.accentColor }}
                      />
                      {p.name}
                    </span>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-slate-400">
                        {view.lastRoundSummary?.remainingCounts[p.id] ?? 0} cards left
                      </span>
                      {view.rules.scoreTarget > 0 && (
                        <span className="font-bold text-amber-300">{p.score} pts</span>
                      )}
                    </div>
                  </div>
                ))}
            </div>

            <div className="flex items-center gap-2.5">
              {isHost ? (
                view.phase === 'round_over' ? (
                  <button
                    type="button"
                    onClick={() => onAction({ type: 'START_NEXT_ROUND', playerId: viewerId })}
                    className="flex-1 py-2.5 rounded-xl bg-[#f6c416] hover:bg-yellow-300 text-slate-950 font-black text-sm transition"
                  >
                    Next Round
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAction({ type: 'RETURN_TO_LOBBY', playerId: viewerId })}
                    className="flex-1 py-2.5 rounded-xl bg-[#f6c416] hover:bg-yellow-300 text-slate-950 font-black text-sm transition"
                  >
                    Back to Lobby
                  </button>
                )
              ) : (
                <div className="flex-1 text-center text-xs text-slate-400 py-2">
                  Waiting for host...
                </div>
              )}
              <button
                type="button"
                onClick={onLeave}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-sm font-semibold text-white transition"
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
