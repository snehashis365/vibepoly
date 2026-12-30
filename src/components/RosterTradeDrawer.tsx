import { ArrowLeftRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatMoney, getActivePlayer } from '../game/rules';
import type { GameState } from '../game/types';

interface RosterTradeDrawerProps {
  state: GameState;
  selfPlayerId: string | null;
  open: boolean;
  onToggleOpen: () => void;
  onOpenTrade: (opponentId: string) => void;
}

export function RosterTradeDrawer({
  state,
  selfPlayerId,
  open,
  onToggleOpen,
  onOpenTrade,
}: RosterTradeDrawerProps) {
  const active = getActivePlayer(state);
  const pendingIncoming = state.pendingTrades.filter(
    (t) => t.status === 'pending' && t.toPlayerId === (state.mode === 'local' ? active?.id : selfPlayerId)
  ).length;

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="Open Players and Trade sidebar"
        className="fixed right-3 top-14 z-20 flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#151920]/94 border border-[#2D333D] text-xs font-semibold text-[#F2F4F7] hover:border-[#D4A14A]/60 transition-colors cursor-pointer pointer-events-auto"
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
      className="fixed right-3 top-14 bottom-20 z-20 w-[240px] max-w-[82vw] flex flex-col rounded-xl bg-[#151920]/94 border border-[#2D333D] shadow-2xl pointer-events-auto overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#2D333D]">
        <span className="font-display font-bold text-sm">Players & Activity</span>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Collapse Players sidebar"
          className="p-1 rounded hover:bg-[#232833] text-[#9DA5B4] hover:text-[#F2F4F7] cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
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

          return (
            <div
              key={p.id}
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition-colors ${
                isTurn
                  ? 'bg-[#222833] border-[#D4A14A]/80'
                  : 'bg-[#1D222C] border-[#2D333D]'
              } ${p.bankrupt ? 'opacity-45 line-through' : ''}`}
            >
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
                    {p.name.slice(0, 1).toUpperCase()}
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
                    {state.mode === 'p2p' && !p.isBot && (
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
                  className="p-1.5 rounded-md bg-[#262C37] text-[#D4A14A] hover:bg-[#323A49] cursor-pointer shrink-0"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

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
