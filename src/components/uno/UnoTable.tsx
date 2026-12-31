import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  Copy,
  Home,
  Layers,
  LayoutGrid,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { canPlayCard, isWildCard } from '../../uno/deck';
import {
  UNO_COLORS,
  type UnoAction,
  type UnoCard as UnoCardType,
  type UnoClientView,
  type UnoColor,
} from '../../uno/types';
import { SOUNDBOARD_CLIPS, SOUNDBOARD_COOLDOWN_MS } from '../../game/soundboardData';
import { UNO_COLOR_HEX, UnoCard, UnoCardBack } from './UnoCard';

interface UnoTableProps {
  state: UnoClientView;
  viewerId: string;
  onAction: (action: UnoAction) => void;
  onLeave: () => void;
  onSendSound: (soundId: string) => void;
  muted: boolean;
  onToggleMute: () => void;
  onSwitchTo3D?: () => void;
  connectionStatus: string;
  latestToast: string | null;
}

const COLOR_LABELS: Record<UnoColor, string> = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
};

export const UnoTable: React.FC<UnoTableProps> = ({
  state,
  viewerId,
  onAction,
  onLeave,
  onSendSound,
  muted,
  onToggleMute,
  onSwitchTo3D,
  connectionStatus,
  latestToast,
}) => {
  const [pickingWildCardId, setPickingWildCardId] = useState<string | null>(null);
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [soundCooldownUntil, setSoundCooldownUntil] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!state.turnDeadline) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [state.turnDeadline]);

  const activePlayerId = state.turnOrder[state.activePlayerIndex] ?? null;
  const isMyTurn =
    (state.phase === 'playing' || state.phase === 'choosing_initial_color') &&
    activePlayerId === viewerId;
  const me = state.players.find((p) => p.id === viewerId) ?? null;
  const isHost = Boolean(me?.isHost);

  // Order opponents clockwise starting after viewer so the table feels natural
  const opponents = useMemo(() => {
    const order = state.turnOrder.length > 0 ? state.turnOrder : state.players.map((p) => p.id);
    const myIdx = order.indexOf(viewerId);
    const orderedIds =
      myIdx === -1
        ? order
        : [...order.slice(myIdx + 1), ...order.slice(0, myIdx)];
    return orderedIds
      .map((id) => state.players.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id !== viewerId));
  }, [state.turnOrder, state.players, viewerId]);

  const remainingSec = state.turnDeadline
    ? Math.max(0, Math.ceil((state.turnDeadline - nowMs) / 1000))
    : null;

  const canChallenge = Boolean(
    isMyTurn && state.pendingChallenge && state.pendingChallenge.victimId === viewerId
  );

  const playableIds = useMemo(() => {
    const set = new Set<string>();
    if (state.phase !== 'playing' || !isMyTurn) return set;
    for (const card of state.myHand) {
      if (state.drawnCardId && card.id !== state.drawnCardId) continue;
      if (
        canPlayCard(
          card,
          state.topDiscard,
          state.activeColor,
          state.pendingDraw,
          state.pendingDrawSource,
          state.rules,
          state.myHand.length
        )
      ) {
        set.add(card.id);
      }
    }
    return set;
  }, [state, isMyTurn]);

  const canSayUno = Boolean(
    state.phase === 'playing' &&
      state.rules.unoCallEnabled &&
      me &&
      !me.saidUno &&
      (me.handCount === 1 || (isMyTurn && me.handCount === 2))
  );

  const catchTarget = state.unoCatchTargetId
    ? state.players.find((p) => p.id === state.unoCatchTargetId && p.id !== viewerId) ?? null
    : null;

  const handleCardClick = (card: UnoCardType) => {
    if (!playableIds.has(card.id)) return;
    if (isWildCard(card)) {
      setPickingWildCardId(card.id);
      return;
    }
    onAction({ type: 'PLAY_CARD', playerId: viewerId, cardId: card.id });
  };

  const handlePickColor = (color: UnoColor) => {
    if (state.phase === 'choosing_initial_color' && isMyTurn) {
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
    const url = `${window.location.origin}${window.location.pathname}#uno=${encodeURIComponent(state.roomId)}`;
    void navigator.clipboard?.writeText(url);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const activeHex = UNO_COLOR_HEX[state.activeColor];
  const needsColorPicker =
    pickingWildCardId !== null || (state.phase === 'choosing_initial_color' && isMyTurn);

  return (
    <div
      className="relative w-full h-full flex flex-col overflow-hidden select-none"
      style={{
        background:
          'radial-gradient(ellipse at 50% 44%, #232a36 0%, #161a22 60%, #101319 100%)',
      }}
    >
      {/* Top slim bar */}
      <header className="relative z-20 flex items-center justify-between px-3 sm:px-5 py-2.5 border-b border-white/10 bg-[#141820]/80 backdrop-blur-md">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onLeave}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 transition"
          >
            <Home size={14} />
            <span className="hidden sm:inline">Leave</span>
          </button>
          <div className="flex items-center gap-2">
            <span className="font-display font-black italic tracking-tight text-lg text-[#f6c416] drop-shadow-[0_1px_0_#e53935]">
              UNO
            </span>
            <button
              type="button"
              onClick={copyRoomLink}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono text-slate-300"
              title="Copy invite link"
            >
              <span>{state.roomId}</span>
              {copiedCode ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onSwitchTo3D && (
            <div className="flex items-center p-0.5 rounded-lg bg-white/5 border border-white/10">
              <button
                type="button"
                onClick={onSwitchTo3D}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-300 hover:text-white transition"
              >
                <Box size={12} /> 3D
              </button>
              <button
                type="button"
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-amber-400 text-slate-950"
              >
                <LayoutGrid size={12} /> 2D
              </button>
            </div>
          )}
          {state.rules.scoreTarget > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-400/30 text-[11px] font-semibold text-amber-200 tabular-nums">
              <Trophy size={12} /> Round {state.roundNumber} · First to {state.rules.scoreTarget}
            </span>
          )}
          <span
            className={[
              'hidden md:inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-semibold border',
              connectionStatus === 'connected'
                ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-200',
            ].join(' ')}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {connectionStatus === 'connected' ? 'Live' : connectionStatus}
          </span>
          <button
            type="button"
            onClick={() => setShowSoundboard((v) => !v)}
            className={[
              'p-2 rounded-lg border text-slate-200 transition',
              showSoundboard
                ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10',
            ].join(' ')}
            title="Soundboard"
          >
            <Volume2 size={15} />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 transition"
            title={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX size={15} className="text-rose-400" /> : <Sparkles size={15} className="text-amber-300" />}
          </button>
        </div>
      </header>

      {/* Soundboard popover */}
      {showSoundboard && (
        <div className="absolute right-3 top-14 z-40 w-80 max-w-[92vw] vp-modal-in">
          <div className="rounded-2xl bg-[#181c24]/95 border border-white/15 shadow-2xl overflow-hidden">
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

      {/* Opponent strip (works cleanly for 1–7 opponents on both mobile & desktop) */}
      <div className="relative z-10 px-2 sm:px-6 pt-3 pb-1 flex items-center justify-start sm:justify-center gap-2 sm:gap-3 overflow-x-auto vp-scroll shrink-0">
        {opponents.map((opp) => {
          const isActive = opp.id === activePlayerId && state.phase === 'playing';
          const isCatchable = opp.id === state.unoCatchTargetId;
          const isUnoSafe = opp.handCount === 1 && opp.saidUno;
          return (
            <div
              key={opp.id}
              className={[
                'relative shrink-0 flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-2 rounded-2xl border transition-all duration-200',
                isActive
                  ? 'bg-[#262c38]/95 border-amber-300/80 shadow-[0_0_20px_rgba(246,196,22,0.28)] scale-[1.03]'
                  : 'bg-[#1a1f28]/80 border-white/10',
                isCatchable ? 'ring-2 ring-rose-500 animate-pulse' : '',
              ].join(' ')}
            >
              {/* Avatar */}
              <div
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs font-bold text-white border-2 shrink-0 overflow-hidden"
                style={{
                  borderColor: isActive ? '#f6c416' : opp.accentColor,
                  background: opp.accentColor,
                }}
              >
                {opp.avatarDataUrl ? (
                  <img src={opp.avatarDataUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  opp.name.slice(0, 2).toUpperCase()
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-semibold text-white truncate max-w-[76px] sm:max-w-[96px]">
                    {opp.name}
                  </span>
                  {opp.isBot && (
                    <span className="text-[9px] px-1 rounded bg-white/10 text-slate-300">BOT</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <div className="flex -space-x-2">
                    {Array.from({ length: Math.min(4, opp.handCount) }).map((_, i) => (
                      <UnoCardBack key={i} size="xs" />
                    ))}
                  </div>
                  <span className="text-[11px] font-bold text-slate-200 tabular-nums">
                    {opp.handCount}
                  </span>
                  {state.rules.scoreTarget > 0 && (
                    <span className="text-[10px] text-amber-300/90 tabular-nums">
                      · {opp.score}p
                    </span>
                  )}
                </div>
              </div>

              {/* UNO badge */}
              {(isUnoSafe || isCatchable) && (
                <span
                  className={[
                    'absolute -top-2 -right-1 px-1.5 py-0.5 rounded-full text-[9px] font-black tracking-wide uppercase shadow',
                    isCatchable ? 'bg-rose-500 text-white' : 'bg-[#f6c416] text-slate-950',
                  ].join(' ')}
                >
                  {isCatchable ? '!' : 'UNO'}
                </span>
              )}

              {isActive && remainingSec !== null && (
                <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-1.5 rounded-full bg-amber-400 text-[#16191f] text-[9px] font-black tabular-nums">
                  {remainingSec}s
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Center table area */}
      <main className="relative flex-1 flex flex-col items-center justify-center px-3 min-h-0">
        {/* Oval table ring with active color glow & direction indicator */}
        <div
          className="relative flex items-center justify-center gap-6 sm:gap-12 px-8 sm:px-16 py-7 sm:py-11 rounded-[999px] border-2 transition-all duration-300"
          style={{
            borderColor: `${activeHex}88`,
            boxShadow: `0 0 60px ${activeHex}28, inset 0 0 40px ${activeHex}18`,
            background: 'rgba(18, 22, 29, 0.55)',
          }}
        >
          {/* Direction icon pills on ring */}
          <div
            className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#16191f] border text-[10px] font-bold tracking-wider uppercase"
            style={{ borderColor: `${activeHex}aa`, color: activeHex }}
          >
            {state.direction === 1 ? <RotateCw size={12} /> : <RotateCcw size={12} />}
            <span>{state.direction === 1 ? 'CW' : 'CCW'}</span>
            <span className="text-slate-400">·</span>
            <span>{COLOR_LABELS[state.activeColor]}</span>
          </div>

          {/* Pending draw stack badge */}
          {state.pendingDraw > 0 && (
            <div className="absolute -bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-1 px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-black shadow-lg animate-bounce">
              <Layers size={13} />
              <span>+{state.pendingDraw} PENALTY</span>
            </div>
          )}

          {/* Draw Pile */}
          <button
            type="button"
            disabled={!isMyTurn || Boolean(state.drawnCardId) || state.phase !== 'playing'}
            onClick={() => onAction({ type: 'DRAW_CARD', playerId: viewerId })}
            className={[
              'relative group focus:outline-none transition-transform duration-150',
              isMyTurn && !state.drawnCardId && state.phase === 'playing'
                ? 'cursor-pointer hover:-translate-y-1.5 active:scale-95'
                : 'cursor-default opacity-85',
            ].join(' ')}
            title={state.pendingDraw > 0 ? `Draw ${state.pendingDraw} penalty cards` : 'Draw a card'}
          >
            <div className="relative">
              <UnoCardBack size="lg" className="translate-x-1.5 translate-y-1.5 opacity-60 absolute inset-0" />
              <UnoCardBack size="lg" />
            </div>
            {isMyTurn && !state.drawnCardId && state.phase === 'playing' && (
              <span className="mt-2 block text-center text-[11px] font-bold text-amber-300 tracking-wide">
                {state.pendingDraw > 0 ? `TAKE +${state.pendingDraw}` : 'DRAW'}
              </span>
            )}
          </button>

          {/* Discard Pile */}
          <div className="relative">
            {state.recentDiscards.slice(0, -1).map((c, idx) => (
              <div
                key={c.id}
                className="absolute inset-0 pointer-events-none"
                style={{
                  transform: `rotate(${(idx % 2 === 0 ? -1 : 1) * (idx + 2) * 3}deg) translate(${(idx - 1) * 2}px, 1px)`,
                  opacity: 0.72,
                }}
              >
                <UnoCard card={c} size="lg" />
              </div>
            ))}
            {state.topDiscard ? (
              <div
                className="relative rounded-2xl transition-all duration-300"
                style={{ boxShadow: `0 0 28px ${activeHex}66` }}
              >
                <UnoCard card={state.topDiscard} size="lg" />
              </div>
            ) : (
              <div className="w-24 h-36 sm:w-28 sm:h-40 rounded-2xl border-2 border-dashed border-white/20" />
            )}
          </div>
        </div>

        {/* Floating status / toast pill */}
        <div className="mt-6 h-8 flex items-center justify-center">
          {latestToast ? (
            <div className="px-3.5 py-1 rounded-full bg-[#1a1f28]/95 border border-white/15 text-xs font-medium text-slate-100 shadow-lg vp-modal-in">
              {latestToast}
            </div>
          ) : isMyTurn ? (
            <div className="flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/50 text-xs font-bold text-amber-200">
              <span>Your turn</span>
              {remainingSec !== null && <span className="tabular-nums">· {remainingSec}s</span>}
            </div>
          ) : activePlayerId ? (
            <div className="px-3.5 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-slate-300">
              Waiting for{' '}
              <span className="font-semibold text-white">
                {state.players.find((p) => p.id === activePlayerId)?.name ?? 'player'}
              </span>
              ...
            </div>
          ) : null}
        </div>

        {/* Inline Color Picker (anchored cleanly above hand when playing a Wild) */}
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
      </main>

      {/* Bottom Dock: Action pills + Local Player Hand */}
      <footer className="relative z-20 px-2 sm:px-5 pt-2 pb-3 sm:pb-4 border-t border-white/10 bg-[#12161d]/85 backdrop-blur-md">
        {/* Contextual Action Buttons */}
        <div className="flex items-center justify-center flex-wrap gap-2 mb-2.5 min-h-[36px]">
          {canChallenge && state.pendingChallenge && (
            <>
              <button
                type="button"
                onClick={() => onAction({ type: 'CHALLENGE_WILD4', playerId: viewerId })}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-black uppercase tracking-wide shadow-lg transition active:scale-95"
              >
                <ShieldAlert size={14} /> Challenge {state.pendingChallenge.offenderName}!
              </button>
              <button
                type="button"
                onClick={() => onAction({ type: 'ACCEPT_WILD4', playerId: viewerId })}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 transition active:scale-95"
              >
                Accept +4
              </button>
            </>
          )}

          {isMyTurn && state.drawnCardId && (
            <button
              type="button"
              onClick={() => onAction({ type: 'PASS_TURN', playerId: viewerId })}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold border border-white/20 transition active:scale-95"
            >
              Keep card & Pass
            </button>
          )}

          {canSayUno && (
            <button
              type="button"
              onClick={() => onAction({ type: 'SAY_UNO', playerId: viewerId })}
              className="flex items-center gap-1.5 px-5 py-1.5 rounded-full bg-[#f6c416] hover:bg-yellow-300 text-slate-950 text-xs font-black italic uppercase tracking-wider shadow-[0_0_20px_rgba(246,196,22,0.55)] animate-pulse transition active:scale-95"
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
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-xs font-black uppercase tracking-wide shadow-[0_0_20px_rgba(244,63,94,0.5)] animate-bounce transition active:scale-95"
            >
              <AlertTriangle size={14} /> Catch {catchTarget.name}! (+2)
            </button>
          )}

          {state.rules.scoreTarget > 0 && me && (
            <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] text-amber-200 font-semibold tabular-nums">
              Your score: {me.score}
            </span>
          )}
        </div>

        {/* Scrollable / Fanned Player Hand */}
        <div className="flex items-end justify-start sm:justify-center gap-0 overflow-x-auto pt-4 pb-1 px-2 vp-scroll">
          {state.myHand.map((card, idx) => {
            const playable = playableIds.has(card.id);
            const overlap =
              state.myHand.length > 10 ? '-ml-7 sm:-ml-8' : state.myHand.length > 7 ? '-ml-4 sm:-ml-5' : '-ml-1.5 sm:-ml-2';
            return (
              <div
                key={card.id}
                className={idx === 0 ? '' : overlap}
                style={{ zIndex: playable ? 10 + idx : idx }}
              >
                <UnoCard
                  card={card}
                  size="md"
                  playable={playable}
                  dimmed={isMyTurn && !playable && state.phase === 'playing'}
                  selected={pickingWildCardId === card.id}
                  onClick={() => handleCardClick(card)}
                />
              </div>
            );
          })}
          {state.myHand.length === 0 && (
            <div className="h-24 flex items-center justify-center text-xs text-slate-400 w-full">
              Empty hand!
            </div>
          )}
        </div>
      </footer>

      {/* Round Over / Game Over Overlay */}
      {(state.phase === 'round_over' || state.phase === 'game_over') && state.lastRoundSummary && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#181c24] border border-amber-300/30 p-6 shadow-2xl vp-modal-in">
            <div className="flex flex-col items-center text-center mb-5">
              <div className="w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center mb-3">
                <Trophy size={28} className="text-amber-300" />
              </div>
              <h2 className="font-display font-black text-2xl text-white">
                {state.phase === 'game_over'
                  ? `${state.lastRoundSummary.winnerName} Wins!`
                  : `Round ${state.roundNumber} Complete`}
              </h2>
              {state.rules.scoreTarget > 0 && (
                <p className="text-xs text-amber-200 mt-1">
                  +{state.lastRoundSummary.pointsAwarded} points awarded to {state.lastRoundSummary.winnerName}
                </p>
              )}
            </div>

            <div className="space-y-1.5 mb-6 max-h-56 overflow-y-auto vp-scroll">
              {[...state.players]
                .sort((a, b) => b.score - a.score)
                .map((p) => (
                  <div
                    key={p.id}
                    className={[
                      'flex items-center justify-between px-3 py-2 rounded-xl border text-xs',
                      p.id === state.lastRoundSummary?.winnerId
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
                        {state.lastRoundSummary?.remainingCounts[p.id] ?? 0} cards left
                      </span>
                      {state.rules.scoreTarget > 0 && (
                        <span className="font-bold text-amber-300">{p.score} pts</span>
                      )}
                    </div>
                  </div>
                ))}
            </div>

            <div className="flex items-center gap-2.5">
              {isHost ? (
                <>
                  {state.phase === 'round_over' ? (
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
                  )}
                </>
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
