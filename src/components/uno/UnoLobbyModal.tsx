import React, { useState } from 'react';
import {
  Bot,
  Camera,
  Check,
  Cloud,
  Copy,
  Crown,
  Play,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useRef } from 'react';
import { BOT_NAME_POOL } from '../../game/bot';
import { PLAYER_ACCENT_COLORS } from '../../game/boardData';
import type { LocalProfile } from '../../game/types';
import { compressAvatarFile } from '../../services/profile';
import type { UnoAction, UnoClientView, UnoRules } from '../../uno/types';

interface UnoLobbyModalProps {
  profile: LocalProfile;
  roomState: UnoClientView | null;
  connectionStatus: string;
  joinError: string | null;
  onCreateRoom: () => void;
  onJoinRoom: (roomId: string) => void;
  onLeaveRoom: () => void;
  onAction: (action: UnoAction) => void;
  onUpdateProfile?: (patch: Partial<LocalProfile>) => void;
  onSwitchToVibePoly: () => void;
}

export const UnoLobbyModal: React.FC<UnoLobbyModalProps> = ({
  profile,
  roomState,
  connectionStatus,
  joinError,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onAction,
  onUpdateProfile,
  onSwitchToVibePoly,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarUpload = async (file?: File | null) => {
    if (!file || !onUpdateProfile) return;
    try {
      const dataUrl = await compressAvatarFile(file);
      onUpdateProfile({ avatarDataUrl: dataUrl });
    } catch {
      // ignore invalid image
    }
  };

  const me = roomState?.players.find((p) => p.id === profile.id) ?? null;
  const isHost = Boolean(me?.isHost);

  const handleCopy = () => {
    if (!roomState) return;
    const url = `${window.location.origin}${window.location.pathname}#uno=${encodeURIComponent(roomState.roomId)}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleAddBot = () => {
    if (!roomState || roomState.players.length >= roomState.rules.maxPlayers) return;
    const usedNames = new Set(roomState.players.map((p) => p.name));
    const name =
      BOT_NAME_POOL.find((n) => !usedNames.has(n)) ?? `Bot ${roomState.players.length + 1}`;
    const color = PLAYER_ACCENT_COLORS[roomState.players.length % PLAYER_ACCENT_COLORS.length];
    onAction({
      type: 'JOIN_LOBBY',
      player: {
        id: `ubot-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name,
        accentColor: color,
        avatarDataUrl: null,
        isBot: true,
        botDifficulty: 'medium',
      },
    });
  };

  const updateRule = <K extends keyof UnoRules>(key: K, value: UnoRules[K]) => {
    onAction({
      type: 'UPDATE_RULES',
      playerId: profile.id,
      rules: { [key]: value },
    });
  };

  const applyOfficialPreset = () => {
    onAction({
      type: 'UPDATE_RULES',
      playerId: profile.id,
      rules: {
        allowStacking: false,
        drawUntilPlayable: false,
        allowWild4Challenge: true,
        unoCallEnabled: true,
        scoreTarget: 500,
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      style={{
        background:
          'radial-gradient(ellipse at 50% 35%, #232a36 0%, #14171d 65%, #0e1015 100%)',
      }}
    >
      <div className="w-full max-w-2xl rounded-3xl bg-[#181c24]/95 border border-white/12 shadow-2xl overflow-hidden vp-modal-in">
        {/* Game Switcher Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-black/20">
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-white/5 border border-white/10">
            <button
              type="button"
              onClick={onSwitchToVibePoly}
              className="px-3 py-1 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition"
            >
              VibePoly
            </button>
            <button
              type="button"
              className="px-3 py-1 rounded-lg text-xs font-black italic bg-[#f6c416] text-slate-950 shadow"
            >
              UNO
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
            <Cloud size={14} />
            <span>Cloud · Hidden Hands</span>
          </div>
        </div>

        {!roomState ? (
          /* Entry screen: Create or Join Cloud UNO Room */
          <div className="p-6 sm:p-8 flex flex-col items-center text-center">
            <div className="mb-3 flex items-center justify-center -space-x-3">
              {['#e53935', '#f6c416', '#2b9d4c', '#1c76d2'].map((hex, i) => (
                <div
                  key={hex}
                  className="w-10 h-14 rounded-lg bg-white p-[2.5px] shadow-lg"
                  style={{ transform: `rotate(${(i - 1.5) * 10}deg)` }}
                >
                  <div
                    className="w-full h-full rounded-[5px] flex items-center justify-center"
                    style={{ background: hex }}
                  >
                    <span className="w-6 h-8 -rotate-[20deg] rounded-[50%] bg-white block" />
                  </div>
                </div>
              ))}
            </div>
            <h1 className="font-display font-black italic text-4xl text-[#f6c416] tracking-tight drop-shadow-[0_2px_0_#e53935]">
              UNO
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-sm">
              Official-style 2–8 player card table with server-verified secret hands, stacking, +4 bluff challenges, and bots.
            </p>

            {joinError && (
              <div className="mt-4 w-full max-w-sm px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                {joinError}
              </div>
            )}

            {/* Shared VibePoly profile preview */}
            <div className="mt-5 w-full max-w-sm flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-black/30 border border-white/10">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="relative w-11 h-11 rounded-full overflow-hidden border-2 shrink-0 group"
                style={{ borderColor: profile.accentColor, background: profile.accentColor }}
                title="Change shared avatar"
              >
                {profile.avatarDataUrl ? (
                  <img src={profile.avatarDataUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-xs font-black text-white">
                    {profile.name.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                  <Camera size={14} className="text-white" />
                </span>
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
              />
              <div className="flex-1 min-w-0 text-left">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Shared VibePoly Profile
                </span>
                <input
                  type="text"
                  maxLength={20}
                  value={profile.name}
                  onChange={(e) => onUpdateProfile?.({ name: e.target.value })}
                  className="w-full bg-transparent text-sm font-bold text-white focus:outline-none truncate"
                />
              </div>
            </div>

            <div className="mt-6 w-full max-w-sm space-y-3">
              <button
                type="button"
                disabled={connectionStatus === 'connecting'}
                onClick={onCreateRoom}
                className="w-full py-3 rounded-xl bg-[#f6c416] hover:bg-yellow-300 disabled:opacity-60 text-slate-950 font-black text-sm tracking-wide shadow-lg transition active:scale-[0.98]"
              >
                {connectionStatus === 'connecting' ? 'Creating room...' : 'Create UNO Room'}
              </button>

              <div className="flex items-center gap-2 text-[11px] text-slate-500 py-1">
                <div className="flex-1 h-px bg-white/10" />
                <span>OR JOIN BY CODE</span>
                <div className="flex-1 h-px bg-white/10" />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.trim())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && joinCode) onJoinRoom(joinCode);
                  }}
                  placeholder="e.g. delta-4821"
                  className="flex-1 px-3 py-2.5 rounded-xl bg-black/35 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300/60"
                />
                <button
                  type="button"
                  disabled={!joinCode || connectionStatus === 'connecting'}
                  onClick={() => onJoinRoom(joinCode)}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 border border-white/15 text-sm font-semibold text-white transition"
                >
                  Join
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Active Room Lobby */
          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-lg text-white flex items-center gap-2">
                  <Users size={18} className="text-amber-300" />
                  Room{' '}
                  <span className="font-mono text-amber-300">{roomState.roomId}</span>
                </h2>
                <p className="text-xs text-slate-400">
                  {roomState.players.length} / {roomState.rules.maxPlayers} seats filled
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-semibold text-white transition"
                >
                  {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                  {copied ? 'Copied!' : 'Invite Link'}
                </button>
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
                  title="Leave room"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Seats list */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Players (2–8)
                  </span>
                  {isHost && roomState.players.length < roomState.rules.maxPlayers && (
                    <button
                      type="button"
                      onClick={handleAddBot}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-[11px] font-semibold text-sky-200 transition"
                    >
                      <Plus size={12} /> Add Bot
                    </button>
                  )}
                </div>

                <div className="space-y-1.5 max-h-64 overflow-y-auto vp-scroll pr-1">
                  {roomState.players.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 overflow-hidden border border-white/25"
                          style={{ background: p.accentColor }}
                        >
                          {p.isBot ? (
                            <Bot size={14} />
                          ) : p.avatarDataUrl ? (
                            <img src={p.avatarDataUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            p.name.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <span className="text-xs font-semibold text-white truncate">
                          {p.name}
                          {p.id === profile.id && (
                            <span className="ml-1 text-[10px] text-amber-300">(you)</span>
                          )}
                        </span>
                        {p.isHost && <Crown size={12} className="text-amber-300 shrink-0" />}
                      </div>

                      {isHost && p.isBot && (
                        <button
                          type="button"
                          onClick={() => onAction({ type: 'LEAVE_LOBBY', playerId: p.id })}
                          className="p-1 text-slate-400 hover:text-rose-400 transition"
                          title="Remove bot"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Rules panel */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Rules
                  </span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={applyOfficialPreset}
                      className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                    >
                      Switch to strict Official
                    </button>
                  )}
                </div>

                <div className="space-y-2 rounded-2xl bg-black/25 border border-white/10 p-3 text-xs">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Allow stacking (+2 / +4)</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={roomState.rules.allowStacking}
                      onChange={(e) => updateRule('allowStacking', e.target.checked)}
                      className="accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Draw until playable</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={roomState.rules.drawUntilPlayable}
                      onChange={(e) => updateRule('drawUntilPlayable', e.target.checked)}
                      className="accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">
                      Wild +4 Challenge rule
                      <span className="block text-[10px] text-slate-400">
                        Off by default (house rule: auto-deals +4 if no counter)
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={roomState.rules.allowWild4Challenge}
                      onChange={(e) => updateRule('allowWild4Challenge', e.target.checked)}
                      className="accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">UNO Call &amp; +2 Catch</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={roomState.rules.unoCallEnabled}
                      onChange={(e) => updateRule('unoCallEnabled', e.target.checked)}
                      className="accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">No power card finish (+2 penalty)</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={roomState.rules.disallowPowerCardFinish}
                      onChange={(e) => updateRule('disallowPowerCardFinish', e.target.checked)}
                      className="accent-amber-400"
                    />
                  </label>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                    <span className="text-slate-200">Win mode</span>
                    <select
                      disabled={!isHost}
                      value={roomState.rules.scoreTarget}
                      onChange={(e) => updateRule('scoreTarget', Number(e.target.value) as 0 | 500)}
                      className="bg-[#181c24] border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white"
                    >
                      <option value={0}>Single round (Quick)</option>
                      <option value={500}>First to 500 (Official)</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-200">Turn timer</span>
                    <select
                      disabled={!isHost}
                      value={roomState.rules.turnTimerSec}
                      onChange={(e) =>
                        updateRule('turnTimerSec', Number(e.target.value) as 0 | 15 | 30 | 60)
                      }
                      className="bg-[#181c24] border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white"
                    >
                      <option value={0}>No limit</option>
                      <option value={15}>15s</option>
                      <option value={30}>30s</option>
                      <option value={60}>60s</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {isHost ? (
              <button
                type="button"
                disabled={roomState.players.length < 2}
                onClick={() => onAction({ type: 'START_GAME', playerId: profile.id })}
                className="w-full py-3 rounded-xl bg-[#f6c416] hover:bg-yellow-300 disabled:opacity-50 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg transition active:scale-[0.98]"
              >
                <Play size={16} fill="currentColor" />
                {roomState.players.length < 2 ? 'Add at least 1 more player or bot' : 'Start UNO Game'}
              </button>
            ) : (
              <div className="text-center text-xs text-slate-400 py-2">
                Waiting for the host to start the game...
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
