import { useState } from 'react';
import { Bot, Check, Copy, Play, Plus, Trash2, Upload, Users } from 'lucide-react';
import {
  PLAYER_ACCENT_COLORS,
  RULES_PRESETS,
  TOKEN_OPTIONS,
} from '../game/boardData';
import { BOT_NAME_POOL } from '../game/bot';
import { formatMoney, type LocalSeatConfig } from '../game/rules';
import type {
  BotDifficulty,
  GameState,
  HouseRules,
  LocalProfile,
  RulesPreset,
} from '../game/types';
import { compressAvatarFile } from '../services/profile';

interface LobbyModalProps {
  profile: LocalProfile;
  roomState: GameState;
  inP2PRoom: boolean;
  roomSlug: string;
  onUpdateProfile: (next: LocalProfile) => void;
  onCreateOrJoinP2P: (slug: string) => void;
  onLeaveP2P: () => void;
  onAddBotP2P: (difficulty: BotDifficulty) => void;
  onRemovePlayerP2P: (playerId: string) => void;
  onStartLocal: (seats: LocalSeatConfig[], rules: HouseRules) => void;
  onUpdateRules: (rules: Partial<HouseRules>) => void;
  onStartP2P: () => void;
  onImportJson: (file: File) => void;
}

const AUCTION_PERCENTS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export function LobbyModal({
  profile,
  roomState,
  inP2PRoom,
  roomSlug,
  onUpdateProfile,
  onCreateOrJoinP2P,
  onLeaveP2P,
  onAddBotP2P,
  onRemovePlayerP2P,
  onStartLocal,
  onUpdateRules,
  onStartP2P,
  onImportJson,
}: LobbyModalProps) {
  const [slugInput, setSlugInput] = useState(roomSlug);
  const [copied, setCopied] = useState(false);
  const [localCount, setLocalCount] = useState(4);
  const [botDiffPick, setBotDiffPick] = useState<BotDifficulty>('medium');
  const [localSeats, setLocalSeats] = useState<LocalSeatConfig[]>([
    { name: profile.name || 'Alex', isBot: false },
    { name: 'Sam', isBot: false },
    { name: BOT_NAME_POOL[0], isBot: true, botDifficulty: 'medium' },
    { name: BOT_NAME_POOL[1], isBot: true, botDifficulty: 'hard' },
    { name: BOT_NAME_POOL[2], isBot: true, botDifficulty: 'easy' },
    { name: BOT_NAME_POOL[3], isBot: true, botDifficulty: 'medium' },
    { name: BOT_NAME_POOL[4], isBot: true, botDifficulty: 'hard' },
    { name: BOT_NAME_POOL[5], isBot: true, botDifficulty: 'easy' },
  ]);
  const [rules, setRules] = useState<HouseRules>(roomState.houseRules);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const activeRules = inP2PRoom ? roomState.houseRules : rules;
  const selfPlayer = roomState.players.find((p) => p.id === profile.id);
  const isHost = !inP2PRoom || !selfPlayer || !!selfPlayer.isHost;

  const applyPreset = (preset: Exclude<RulesPreset, 'custom'>) => {
    const next = { ...RULES_PRESETS[preset] };
    setRules(next);
    if (inP2PRoom) onUpdateRules(next);
  };

  const patchRule = (patch: Partial<HouseRules>) => {
    const next = { ...activeRules, ...patch, preset: 'custom' as const };
    setRules(next);
    if (inP2PRoom) onUpdateRules(next);
  };

  const handleCopyInvite = () => {
    const url = `${window.location.origin}${window.location.pathname}#room=${encodeURIComponent(roomSlug)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleAvatarUpload = async (file: File) => {
    setAvatarError(null);
    try {
      const dataUrl = await compressAvatarFile(file);
      onUpdateProfile({ ...profile, avatarDataUrl: dataUrl });
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Invalid image');
    }
  };

  const updateSeat = (idx: number, patch: Partial<LocalSeatConfig>) => {
    setLocalSeats((prev) => prev.map((seat, i) => (i === idx ? { ...seat, ...patch } : seat)));
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-none">
      <div className="w-full max-w-[860px] max-h-[92vh] flex flex-col rounded-2xl bg-[#151920]/94 border border-[#2D333D] shadow-2xl overflow-hidden pointer-events-auto">
        {/* Title header */}
        <div className="px-6 py-4 border-b border-[#2D333D] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl tracking-tight text-[#F2F4F7]">
              VibePoly <span className="text-[#D4A14A]">3D</span>
            </h1>
            <p className="text-xs text-[#9DA5B4]">
              Global Brands Edition · Serverless P2P, Bots &amp; Local Pass-and-Play · 2–8 Players
            </p>
          </div>
          <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#212630] border border-[#2D333D] text-xs font-semibold text-[#CBD5E1] hover:text-[#F2F4F7] cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Load Save JSON</span>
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
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 p-6 overflow-y-auto vp-scroll">
          {/* Left: Profile & Room Mode */}
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                Your Profile &amp; 3D Token
              </div>
              <div className="flex items-center gap-3">
                <label
                  title="Upload optional avatar image"
                  className="relative w-12 h-12 rounded-full flex items-center justify-center border-2 cursor-pointer overflow-hidden shrink-0"
                  style={{ borderColor: profile.accentColor, backgroundColor: '#1E232B' }}
                >
                  {profile.avatarDataUrl ? (
                    <img src={profile.avatarDataUrl} alt="Avatar" className="w-full h-full object-cover" />
                  ) : (
                    <span className="font-display font-bold text-base" style={{ color: profile.accentColor }}>
                      {(profile.name || 'P').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAvatarUpload(f);
                    }}
                  />
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={profile.name}
                  placeholder="Display name"
                  aria-label="Display name"
                  onChange={(e) => {
                    onUpdateProfile({ ...profile, name: e.target.value });
                    updateSeat(0, { name: e.target.value });
                  }}
                  className="flex-1 bg-[#1D222C] border border-[#2D333D] rounded-lg px-3 py-2 text-sm text-[#F2F4F7] focus:outline-none focus:border-[#D4A14A]"
                />
              </div>
              {avatarError && <p className="text-[11px] text-[#FCA5A5]">{avatarError}</p>}

              <div className="flex flex-wrap gap-1.5">
                {PLAYER_ACCENT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select color ${hex}`}
                    onClick={() => onUpdateProfile({ ...profile, accentColor: hex })}
                    className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                      profile.accentColor === hex ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {TOKEN_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateProfile({ ...profile, tokenShape: t.id })}
                    className={`px-2.5 py-1.5 rounded-lg text-left text-xs border cursor-pointer transition-colors ${
                      profile.tokenShape === t.id
                        ? 'bg-[#262C38] border-[#D4A14A] text-[#F2F4F7]'
                        : 'bg-[#1B2029] border-[#2D333D] text-[#9DA5B4] hover:text-[#F2F4F7]'
                    }`}
                  >
                    <div className="font-semibold truncate">{t.label}</div>
                    <div className="text-[10px] opacity-75 truncate">{t.description}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Room / Local mode box */}
            {!inP2PRoom ? (
              <div className="space-y-3 pt-3 border-t border-[#2D333D]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                  Online P2P Room (WebRTC)
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={slugInput}
                    aria-label="Room ID"
                    onChange={(e) => setSlugInput(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                    placeholder="room-code"
                    className="flex-1 bg-[#1D222C] border border-[#2D333D] rounded-lg px-3 py-2 text-xs font-mono text-[#F2F4F7]"
                  />
                  <button
                    type="button"
                    onClick={() => onCreateOrJoinP2P(slugInput || roomSlug)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#262C38] border border-[#D4A14A]/60 text-[#D4A14A] hover:bg-[#313949] cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Join Room</span>
                  </button>
                </div>

                <div className="pt-2 space-y-2 border-t border-[#2D333D]">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                    <span>Local Pass-and-Play &amp; Bots</span>
                    <span className="font-mono text-[#F2F4F7]">{localCount} seats</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    value={localCount}
                    aria-label="Local player count"
                    onChange={(e) => setLocalCount(Number(e.target.value))}
                    className="vp-slider w-full"
                  />
                  <div className="space-y-1.5 max-h-[168px] overflow-y-auto vp-scroll pr-1">
                    {Array.from({ length: localCount }).map((_, idx) => {
                      const seat = localSeats[idx];
                      return (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={18}
                            value={seat.name}
                            aria-label={`Seat ${idx + 1} name`}
                            onChange={(e) => updateSeat(idx, { name: e.target.value })}
                            className="flex-1 min-w-0 bg-[#1D222C] border border-[#2D333D] rounded px-2 py-1 text-xs text-[#F2F4F7]"
                          />
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSeat(idx, {
                                  isBot: !seat.isBot,
                                  botDifficulty: seat.botDifficulty ?? 'medium',
                                })
                              }
                              aria-label={`Toggle bot for seat ${idx + 1}`}
                              title={seat.isBot ? 'Switch to Human' : 'Switch to Bot'}
                              className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer shrink-0 ${
                                seat.isBot
                                  ? 'bg-[#1E3A5F] border-[#3B82F6]/60 text-[#93C5FD]'
                                  : 'bg-[#1D222C] border-[#2D333D] text-[#9DA5B4]'
                              }`}
                            >
                              <Bot className="w-3 h-3" />
                              <span>{seat.isBot ? 'Bot' : 'Human'}</span>
                            </button>
                          )}
                          {idx > 0 && seat.isBot && (
                            <select
                              aria-label={`Bot difficulty for seat ${idx + 1}`}
                              value={seat.botDifficulty ?? 'medium'}
                              onChange={(e) =>
                                updateSeat(idx, {
                                  botDifficulty: e.target.value as BotDifficulty,
                                })
                              }
                              className="bg-[#151920] border border-[#2D333D] rounded px-1.5 py-1 text-[10px] text-[#F2F4F7] shrink-0"
                            >
                              <option value="easy">Easy</option>
                              <option value="medium">Med</option>
                              <option value="hard">Hard</option>
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 pt-3 border-t border-[#2D333D]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#D4A14A]">Room #{roomSlug}</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#262C38] text-[#F2F4F7] hover:bg-[#313949] cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Copied' : 'Copy Invite Link'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveP2P}
                      className="px-2.5 py-1 rounded-md text-xs text-[#9DA5B4] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      Leave
                    </button>
                  </div>
                </div>

                {isHost && roomState.players.length < activeRules.maxPlayers && (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="New bot difficulty"
                      value={botDiffPick}
                      onChange={(e) => setBotDiffPick(e.target.value as BotDifficulty)}
                      className="bg-[#1D222C] border border-[#2D333D] rounded-lg px-2.5 py-1.5 text-xs text-[#F2F4F7]"
                    >
                      <option value="easy">Easy Bot</option>
                      <option value="medium">Medium Bot</option>
                      <option value="hard">Hard Bot</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onAddBotP2P(botDiffPick)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1E3A5F] border border-[#3B82F6]/60 text-[#93C5FD] hover:bg-[#264A79] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Bot</span>
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  {roomState.players.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#1D222C] border border-[#2D333D] text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.accentColor }} />
                        <span className="font-semibold">{p.name}</span>
                        {p.isHost && <span className="text-[10px] font-mono text-[#D4A14A]">Host</span>}
                        {p.isBot && (
                          <span className="text-[9px] font-mono uppercase px-1 rounded bg-[#1E3A5F] text-[#93C5FD]">
                            Bot · {p.botDifficulty ?? 'med'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-[#9DA5B4] font-mono">
                          {p.tokenShape.replace('_', ' ')}
                        </span>
                        {isHost && p.isBot && (
                          <button
                            type="button"
                            onClick={() => onRemovePlayerP2P(p.id)}
                            aria-label={`Remove ${p.name}`}
                            className="p-0.5 text-[#9DA5B4] hover:text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: House Rules Configurator */}
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                House Rules Presets
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['classic', 'Classic'],
                    ['turbo', 'Turbo 45m'],
                    ['chaos', 'Chaos'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={!isHost}
                    onClick={() => applyPreset(id)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-50 ${
                      activeRules.preset === id
                        ? 'bg-[#D4A14A] text-[#16191F] border-[#D4A14A]'
                        : 'bg-[#1D222C] text-[#CBD5E1] border-[#2D333D] hover:text-[#F2F4F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 bg-[#1B2029] p-4 rounded-xl border border-[#2D333D]">
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9DA5B4]">Starting Cash</span>
                  <span className="font-mono font-bold tabular-nums">{formatMoney(activeRules.startingCash)}</span>
                </div>
                <input
                  type="range"
                  min={1000}
                  max={5000}
                  step={100}
                  disabled={!isHost}
                  value={activeRules.startingCash}
                  onChange={(e) => patchRule({ startingCash: Number(e.target.value) })}
                  className="vp-slider w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9DA5B4]">Payday Salary</span>
                  <span className="font-mono font-bold tabular-nums">{formatMoney(activeRules.paydaySalary)}</span>
                </div>
                <input
                  type="range"
                  min={100}
                  max={500}
                  step={25}
                  disabled={!isHost}
                  value={activeRules.paydaySalary}
                  onChange={(e) => patchRule({ paydaySalary: Number(e.target.value) })}
                  className="vp-slider w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9DA5B4]">Auction Starting Price</span>
                  <span className="font-mono font-bold tabular-nums">
                    {activeRules.auctionStartPercent ?? 10}% of list
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={10}
                    disabled={!isHost}
                    aria-label="Auction starting price percentage"
                    value={activeRules.auctionStartPercent ?? 10}
                    onChange={(e) => patchRule({ auctionStartPercent: Number(e.target.value) })}
                    className="vp-slider flex-1"
                  />
                  <select
                    aria-label="Select auction start percent"
                    disabled={!isHost}
                    value={activeRules.auctionStartPercent ?? 10}
                    onChange={(e) => patchRule({ auctionStartPercent: Number(e.target.value) })}
                    className="bg-[#151920] border border-[#2D333D] rounded px-1.5 py-0.5 text-[11px] font-mono text-[#F2F4F7]"
                  >
                    {AUCTION_PERCENTS.map((pct) => (
                      <option key={pct} value={pct}>
                        {pct}%
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-1 text-xs">
                {(
                  [
                    ['doublePaydayExact', '2× Salary on exact Payday landing'],
                    ['cashbackJackpot', 'Cashback Lounge tax jackpot'],
                    ['auctionsEnabled', 'Mandatory 15s live auctions'],
                    ['evenBuildRule', 'Even-build rule across color sets'],
                    ['allowMultipleBuildsPerTurn', 'Build multiple times per turn'],
                    ['taxAuditRent', 'Collect rent while in Jail'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-[#CBD5E1]">{label}</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={activeRules[key]}
                      onChange={(e) => patchRule({ [key]: e.target.checked })}
                      className="accent-[#D4A14A] w-4 h-4"
                    />
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#2D333D] text-xs">
                <span className="text-[#9DA5B4]">Turn Timer</span>
                <select
                  aria-label="Turn timer"
                  disabled={!isHost}
                  value={activeRules.turnTimerSec}
                  onChange={(e) => patchRule({ turnTimerSec: Number(e.target.value) as 0 | 30 | 60 | 90 })}
                  className="bg-[#151920] border border-[#2D333D] rounded px-2 py-1 text-xs text-[#F2F4F7]"
                >
                  <option value={0}>Off</option>
                  <option value={30}>30s</option>
                  <option value={60}>60s</option>
                  <option value={90}>90s</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Footer primary CTA */}
        <div className="px-6 py-4 border-t border-[#2D333D] flex flex-wrap items-center justify-between gap-3 bg-[#12161C]">
          <span className="text-[11px] text-[#9DA5B4]">
            Drag to orbit · Scroll to zoom · Click any 3D tile for deed details · Press H to hide HUD
          </span>
          {!inP2PRoom ? (
            <button
              type="button"
              data-start="true"
              onClick={() => onStartLocal(localSeats.slice(0, localCount), rules)}
              className="flex items-center gap-2 px-6 py-2.5 rounded-lg text-sm font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Match</span>
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              disabled={!isHost || roomState.players.length < 2}
              onClick={onStartP2P}
              className="flex items-center gap-2 px-6 py-2.5 rounded-lg text-sm font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{roomState.players.length < 2 ? 'Waiting for players...' : 'Start P2P Match'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
