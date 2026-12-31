import { ArrowLeftRight, ChevronLeft, ChevronRight, Clock, Pencil, Trash2, X } from 'lucide-react';
import { formatMoney, getActivePlayer, getDisconnectPolicy, isNetworkMode } from '../game/rules';
import { getPlayerInitials } from '../three/atlas';
import type { DisconnectPolicy, GameState, TradeOffer } from '../game/types';

interface RosterTradeDrawerProps {
  state: GameState;
  selfPlayerId: string | null;
  isHost?: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onOpenTrade: (opponentId: string) => void;
  onProposeDisconnectPolicy?: (targetPlayerId: string, policy: DisconnectPolicy) => void;
  onEditQueuedTrade?: (trade: TradeOffer) => void;
  onCancelQueuedTrade?: (tradeId: string) => void;
}

export function RosterTradeDrawer({
  state,
  selfPlayerId,
  isHost = false,
  open,
  onToggleOpen,
  onOpenTrade,
  onProposeDisconnectPolicy,
  onEditQueuedTrade,
  onCancelQueuedTrade,
}: RosterTradeDrawerProps) {
  const active = getActivePlayer(state);
  const viewerId = state.mode === 'local' ? active?.id ?? null : selfPlayerId;
  const pendingIncoming = state.pendingTrades.filter(
    (t) => t.status === 'pending' && t.toPlayerId === viewerId
  ).length;
  const queuedMine = state.pendingTrades.filter(
    (t) => t.status === 'queued' && t.fromPlayerId === viewerId
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="Open Players and Trade sidebar"
        className="hidden md:flex fixed right-3 top-14 z-20 items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#151920]/94 border border-[#2D333D] text-xs font-semibold text-[#F2F4F7] hover:border-[#D4A14A]/60 transition-colors cursor-pointer pointer-events-auto"
      >
        <ChevronLeft className="w-3.5 h-3.5 text-[#D4A14A]" />
        <span>Players</span>
        {pendingIncoming > 0 && (
          <span className="px-1.5 py-0.2 rounded bg-[#D4A14A] text-[#16191F] font-mono text-[10px] font-bold">
            {pendingIncoming}
          </span>
        )}
      </button>
    );
  }

  return (
    <aside
      aria-label="Players and live feed"
      className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[25] max-h-[60dvh] rounded-t-2xl border-t border-x border-[#2D333D] bg-[#151920]/98 md:inset-x-auto md:right-3 md:top-14 md:bottom-20 md:max-h-none md:w-[240px] md:max-w-[82vw] md:rounded-xl md:border md:pb-0 md:z-20 md:bg-[#151920]/94 flex flex-col shadow-2xl pointer-events-auto overflow-hidden"
    >
      {/* Mobile sheet handle */}
      <div className="flex justify-center pt-2 pb-1 md:hidden">
        <span className="w-10 h-1 rounded-full bg-[#3A4150]" />
      </div>
      <div className="flex items-center justify-between px-4 md:px-3.5 py-2 md:py-2.5 border-b border-[#2D333D]">
        <span className="font-display font-bold text-sm">Players & Activity</span>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Collapse Players sidebar"
          className="p-1.5 md:p-1 rounded-lg md:rounded hover:bg-[#232833] text-[#9DA5B4] hover:text-[#F2F4F7] cursor-pointer"
        >
          <ChevronRight className="hidden md:block w-4 h-4" />
          <X className="md:hidden w-4 h-4" />
        </button>
      </div>

      {/* Player Roster */}
      <div className="p-3 space-y-1.5 border-b border-[#2D333D] max-h-[52%] overflow-y-auto vp-scroll">
        {state.turnOrder.map((pid) => {
          const p = state.players.find((pl) => pl.id === pid);
          if (!p) return null;
          const isTurn = active?.id === p.id && state.phase !== 'game_over';
          const canTradeWith =
            !p.bankrupt &&
            p.id !== (state.mode === 'local' ? active?.id : selfPlayerId) &&
            state.phase !== 'lobby' &&
            state.phase !== 'game_over';

          const isOffline =
            isNetworkMode(state.mode) &&
            !p.isBot &&
            !p.bankrupt &&
            p.connectionStatus !== 'connected';
          const policy = getDisconnectPolicy(state, p.id);

          return (
            <div
              key={p.id}
              className={`px-2.5 py-2 rounded-lg border transition-colors space-y-1.5 ${
                isTurn
                  ? 'bg-[#222833] border-[#D4A14A]/80'
                  : 'bg-[#1D222C] border-[#2D333D]'
              } ${p.bankrupt ? 'opacity-45 line-through' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {p.avatarDataUrl ? (
                    <img
                      src={p.avatarDataUrl}
                      alt={p.name}
                      className="w-7 h-7 rounded-full object-cover border shrink-0"
                      style={{ borderColor: p.accentColor }}
                    />
                  ) : (
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-[#16191F] shrink-0"
                      style={{ backgroundColor: p.accentColor }}
                    >
                      {getPlayerInitials(p.name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">{p.name}</span>
                      {p.isBot && (
                        <span className="text-[9px] font-mono uppercase px-1 rounded bg-[#2A3242] text-[#93C5FD] shrink-0">
                          {p.botDifficulty ?? 'med'}
                        </span>
                      )}
                      {isNetworkMode(state.mode) && !p.isBot && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            backgroundColor:
                              p.connectionStatus === 'connected'
                                ? '#10B981'
                                : p.connectionStatus === 'reconnecting'
                                  ? '#F59E0B'
                                  : '#6B7280',
                          }}
                          title={`Connection: ${p.connectionStatus}`}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-[#9DA5B4]">
                      <span className="text-[#F2F4F7] font-semibold">{formatMoney(p.cash)}</span>
                      {p.inTaxAudit && <span className="text-[#FCA5A5]">· Jail</span>}
                      {isTurn && <span className="text-[#D4A14A]">· Turn</span>}
                    </div>
                  </div>
                </div>

                {canTradeWith && (
                  <button
                    type="button"
                    onClick={() => onOpenTrade(p.id)}
                    title={`Trade with ${p.name}`}
                    aria-label={`Trade with ${p.name}`}
                    className="p-2 md:p-1.5 rounded-md bg-[#262C37] text-[#D4A14A] hover:bg-[#323A49] cursor-pointer shrink-0"
                  >
                    <ArrowLeftRight className="w-4 h-4 md:w-3.5 md:h-3.5" />
                  </button>
                )}
              </div>

              {isOffline && (
                <div className="flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-[#2D333D] text-[10px]">
                  <span className="text-[#FCD34D] font-mono">
                    {policy === 'bot_proxy' ? 'Hard Bot Proxy' : 'Offline · Skipping'}
                  </span>
                  {isHost && onProposeDisconnectPolicy && !state.activeDisconnectVote && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onProposeDisconnectPolicy(
                            p.id,
                            policy === 'bot_proxy' ? 'skip' : 'bot_proxy'
                          )
                        }
                        className="px-1.5 py-0.5 rounded bg-[#262C37] border border-[#D4A14A]/50 text-[#FDE68A] hover:bg-[#323A49] cursor-pointer font-semibold"
                      >
                        {policy === 'bot_proxy' ? 'Vote Skip' : 'Vote Hard Bot'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Queued Trade Offers */}
      {queuedMine.length > 0 && (
        <div className="p-2.5 border-b border-[#2D333D] bg-[#171C24] space-y-1.5">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#93C5FD]">
            <Clock className="w-3 h-3" />
            <span>Queued Trades ({queuedMine.length})</span>
          </div>
          {queuedMine.map((tr) => {
            const target = state.players.find((pl) => pl.id === tr.toPlayerId);
            return (
              <div
                key={tr.id}
                className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded bg-[#1D222C] border border-[#3B82F6]/40 text-[11px]"
              >
                <span className="truncate text-[#E2E8F0]">To {target?.name ?? 'Player'}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {onEditQueuedTrade && (
                    <button
                      type="button"
                      onClick={() => onEditQueuedTrade(tr)}
                      aria-label={`Edit queued trade to ${target?.name ?? 'player'}`}
                      className="p-1 rounded hover:bg-[#2A3242] text-[#93C5FD] cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                  {onCancelQueuedTrade && (
                    <button
                      type="button"
                      onClick={() => onCancelQueuedTrade(tr.id)}
                      aria-label={`Cancel queued trade to ${target?.name ?? 'player'}`}
                      className="p-1 rounded hover:bg-[#450A0A] text-[#FCA5A5] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Live Event Feed */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3.5 py-2 text-[10px] font-semibold text-[#9DA5B4] uppercase tracking-wider border-b border-[#2D333D]/60">
          Event Feed
        </div>
        <div className="flex-1 overflow-y-auto vp-scroll px-3 py-2 space-y-2 text-[11px] leading-snug">
          {state.eventLog.slice(0, 30).map((entry) => (
            <div key={entry.id} className="text-[#CBD5E1] border-b border-[#262B35] pb-1.5 last:border-b-0">
              {entry.actorColor && (
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle"
                  style={{ backgroundColor: entry.actorColor }}
                />
              )}
              <span
                className={
                  entry.tone === 'buy'
                    ? 'text-[#FDE68A]'
                    : entry.tone === 'warn'
                      ? 'text-[#FCA5A5]'
                      : entry.tone === 'trade'
                        ? 'text-[#93C5FD]'
                        : entry.tone === 'money'
                          ? 'text-[#86EFAC]'
                          : ''
                }
              >
                {entry.message}
              </span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
