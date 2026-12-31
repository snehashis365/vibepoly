import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Cloud,
  Copy,
  Crown,
  Lock,
  Pencil,
  Play,
  Plus,
  Radio,
  Trash2,
  Upload,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  PLAYER_ACCENT_COLORS,
  RULES_PRESETS,
  TOKEN_OPTIONS,
} from '../game/boardData';
import { BOT_NAME_POOL } from '../game/bot';
import {
  DEFAULT_AUCTION_DURATION_SEC,
  DEFAULT_MAX_TRADE_GAP,
  DEFAULT_MORTGAGE_EXPIRY_TURNS,
  formatMoney,
  getTakenLobbyClaims,
  normalizeLobbyName,
  type LocalSeatConfig,
} from '../game/rules';
import type {
  BotDifficulty,
  GameState,
  HouseRules,
  LocalProfile,
  RulesPreset,
} from '../game/types';
import type { P2PConnectionStatus } from '../services/p2p';
import { compressAvatarFile } from '../services/profile';

interface LobbyModalProps {
  profile: LocalProfile;
  roomState: GameState;
  inP2PRoom: boolean;
  p2pStatus: P2PConnectionStatus;
  p2pPeerCount: number;
  invitedSlug: string | null;
  invitedCloudSlug?: string | null;
  roomSlug: string;
  p2pSearchState: { status: 'searching' | 'not_found'; slug: string } | null;
  cloudServerUrl: string;
  onChangeCloudServerUrl: (url: string) => void;
  onClearP2PSearch: () => void;
  onUpdateProfile: (next: LocalProfile) => boolean;
  onCreateP2P: (slug: string) => void;
  onJoinP2P: (slug: string) => void;
  onCreateCloud: (slug: string) => void;
  onJoinCloud: (slug: string) => void;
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
  p2pStatus,
  p2pPeerCount,
  invitedSlug,
  invitedCloudSlug,
  roomSlug,
  p2pSearchState,
  cloudServerUrl,
  onChangeCloudServerUrl,
  onClearP2PSearch,
  onUpdateProfile,
  onCreateP2P,
  onJoinP2P,
  onCreateCloud,
  onJoinCloud,
  onLeaveP2P,
  onAddBotP2P,
  onRemovePlayerP2P,
  onStartLocal,
  onUpdateRules,
  onStartP2P,
  onImportJson,
}: LobbyModalProps) {
  const [activeTab, setActiveTab] = useState<'local' | 'p2p' | 'cloud'>(() =>
    inP2PRoom
      ? roomState.mode === 'p2p'
        ? 'p2p'
        : 'cloud'
      : invitedSlug
        ? 'p2p'
        : 'cloud'
  );
  const [mobileSection, setMobileSection] = useState<'profile' | 'players' | 'rules'>('players');
  const [slugInput, setSlugInput] = useState(roomSlug);
  const [nameDraft, setNameDraft] = useState(profile.name);
  const [nameError, setNameError] = useState<string | null>(null);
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

  useEffect(() => {
    setNameDraft(profile.name);
    setNameError(null);
  }, [profile.name]);

  useEffect(() => {
    if (inP2PRoom) {
      setActiveTab('p2p');
    }
  }, [inP2PRoom]);

  useEffect(() => {
    setSlugInput(roomSlug);
  }, [roomSlug]);

  const activeRules = inP2PRoom ? roomState.houseRules : rules;
  const selfPlayer = roomState.players.find((p) => p.id === profile.id);
  const hostPlayer = roomState.players.find((p) => p.isHost) ?? roomState.players[0];
  const isHost = !inP2PRoom || !selfPlayer || !!selfPlayer.isHost;

  // Live uniqueness claims inside a P2P room (or seat-0 conflicts locally)
  const taken = useMemo(() => {
    if (!inP2PRoom) {
      return {
        names: new Map<string, string>(),
        colors: new Map<string, string>(),
        tokens: new Map(),
      };
    }
    return getTakenLobbyClaims(roomState.players, profile.id);
  }, [inP2PRoom, roomState.players, profile.id]);

  // Duplicate-name check for Local Pass-and-Play seats
  const localDuplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (let i = 0; i < localCount; i++) {
      const key = normalizeLobbyName(localSeats[i].name).toLowerCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [k, c] of counts) {
      if (c > 1) dups.add(k);
    }
    return dups;
  }, [localSeats, localCount]);

  const commitName = (raw: string) => {
    const cleaned = normalizeLobbyName(raw);
    if (!cleaned) {
      setNameError('Enter a display name.');
      return;
    }
    if (inP2PRoom) {
      const owner = taken.names.get(cleaned.toLowerCase());
      if (owner) {
        setNameError(`Already taken by ${owner}.`);
        return;
      }
    }
    setNameError(null);
    if (cleaned !== profile.name) {
      const ok = onUpdateProfile({ ...profile, name: cleaned });
      if (ok && !inP2PRoom) {
        updateSeat(0, { name: cleaned });
      }
    }
  };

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
    const kind = roomState.mode === 'cloud' ? 'cloud' : 'room';
    const url = `${window.location.origin}${window.location.pathname}#${kind}=${encodeURIComponent(roomSlug)}`;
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

  const p2pBadge = (() => {
    if (p2pStatus === 'connecting') {
      return { label: 'Connecting…', cls: 'bg-[#292519] border-[#D4A14A]/40 text-[#FCD34D]', icon: Radio };
    }
    if (p2pStatus === 'connected' || p2pPeerCount > 0) {
      return {
        label: `${p2pPeerCount} peer${p2pPeerCount === 1 ? '' : 's'} connected`,
        cls: 'bg-[#10261F] border-[#10B981]/50 text-[#6EE7B7]',
        icon: Radio,
      };
    }
    if (p2pStatus === 'error') {
      return { label: 'Relay issue', cls: 'bg-[#2D1819] border-[#EF4444]/50 text-[#FCA5A5]', icon: WifiOff };
    }
    return { label: 'Waiting for peers', cls: 'bg-[#1C2331] border-[#3B82F6]/40 text-[#93C5FD]', icon: Radio };
  })();

  const BadgeIcon = p2pBadge.icon;
  const openSeats = Math.max(0, activeRules.maxPlayers - roomState.players.length);
  const nameDraftDirty = normalizeLobbyName(nameDraft) !== profile.name;
  const nameDraftOwner = inP2PRoom
    ? taken.names.get(normalizeLobbyName(nameDraft).toLowerCase())
    : undefined;

  return (
    <div className="fixed inset-0 z-30 flex items-end md:items-center justify-center p-0 md:p-4 md:pt-12 pointer-events-none">
      <div className="w-full max-w-[940px] max-h-[94dvh] md:max-h-[calc(96vh-3rem)] flex flex-col rounded-t-2xl md:rounded-2xl bg-[#151920]/96 border-t border-x md:border border-[#2D333D] shadow-2xl overflow-hidden pointer-events-auto">
        {/* Title header + Mode Switcher */}
        <div className="px-4 md:px-5 py-3 border-b border-[#2D333D] flex flex-wrap items-center justify-between gap-2.5 md:gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl tracking-tight text-[#F2F4F7]">
              VibePoly <span className="text-[#D4A14A]">3D</span>
            </h1>
            <p className="text-xs text-[#9DA5B4]">
              Serverless P2P, Bots &amp; Local Pass-and-Play · 2–8 Players
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!inP2PRoom && (
              <div className="inline-flex rounded-lg bg-[#1B2029] p-0.5 border border-[#2D333D]">
                <button
                  type="button"
                  onClick={() => setActiveTab('local')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                    activeTab === 'local'
                      ? 'bg-[#2B3240] text-[#F2F4F7]'
                      : 'text-[#9DA5B4] hover:text-[#F2F4F7]'
                  }`}
                >
                  Local &amp; Bots
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearP2PSearch();
                    setActiveTab('p2p');
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                    activeTab === 'p2p'
                      ? 'bg-[#D4A14A] text-[#16191F]'
                      : 'text-[#9DA5B4] hover:text-[#F2F4F7]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Online P2P</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearP2PSearch();
                    setActiveTab('cloud');
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                    activeTab === 'cloud'
                      ? 'bg-[#38BDF8] text-[#0F172A]'
                      : 'text-[#9DA5B4] hover:text-[#F2F4F7]'
                  }`}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Cloud Hosted</span>
                </button>
              </div>
            )}
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#212630] border border-[#2D333D] text-xs font-semibold text-[#CBD5E1] hover:text-[#F2F4F7] cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Load Save</span>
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
        </div>

        {/* Invited banner when opening #room=<slug> or #cloud=<slug> */}
        {!inP2PRoom && ((invitedSlug && activeTab === 'p2p') || (invitedCloudSlug && activeTab === 'cloud')) && (
          <div className="px-6 py-2.5 bg-[#1C2433] border-b border-[#3B82F6]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#BFDBFE]">
              Invited to {activeTab === 'cloud' ? 'Cloud Hosted' : 'private P2P'} room{' '}
              <strong className="font-mono text-[#F2F4F7]">
                #{activeTab === 'cloud' ? invitedCloudSlug : invitedSlug}
              </strong>
              . Pick your name &amp; piece below, then click Join Room.
            </span>
          </div>
        )}

        {/* Mobile 3-tab switcher (< 768px only) */}
        <div className="md:hidden grid grid-cols-3 gap-1 px-4 py-2 bg-[#12161C] border-b border-[#2D333D]">
          {(
            [
              ['players', 'Players'],
              ['profile', 'Profile'],
              ['rules', 'Rules'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMobileSection(id)}
              className={`min-h-[38px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                mobileSection === id
                  ? 'bg-[#262C38] border-[#D4A14A] text-[#F2F4F7]'
                  : 'bg-[#181C24] border-[#2D333D] text-[#9DA5B4]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-4 md:px-5 py-3.5 md:py-4 overflow-y-auto vp-scroll">
          {/* Left Column: Private P2P Room Roster OR Local Seat Setup + Profile Picker */}
          <div className={`${mobileSection === 'rules' ? 'hidden md:block' : 'block'} space-y-3`}>
            {inP2PRoom ? (
              <div className={`${mobileSection === 'players' ? 'block' : 'hidden md:block'} space-y-2.5 bg-[#1B2029] p-3.5 rounded-xl border border-[#2D333D]`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-mono font-bold text-[#D4A14A] truncate">
                      #{roomSlug}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${p2pBadge.cls}`}
                    >
                      <BadgeIcon className="w-3 h-3" />
                      <span>{p2pBadge.label}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#2A3140] text-[#F2F4F7] hover:bg-[#364053] cursor-pointer"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-[#10B981]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copied ? 'Copied!' : 'Copy Invite'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveP2P}
                      className="px-2 py-1 rounded-md text-xs text-[#9DA5B4] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      Leave
                    </button>
                  </div>
                </div>

                {/* Roster Header */}
                <div className="flex items-center justify-between pt-2 border-t border-[#2D333D] text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                  <span>Room Roster</span>
                  <span className="font-mono text-[#F2F4F7]">
                    {roomState.players.length} / {activeRules.maxPlayers} seats
                  </span>
                </div>

                {/* Player Cards */}
                <div className="space-y-1.5 max-h-[168px] overflow-y-auto vp-scroll pr-1">
                  {roomState.players.map((p) => {
                    const isSelf = p.id === profile.id;
                    const tokenMeta = TOKEN_OPTIONS.find((t) => t.id === p.tokenShape);
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${
                          isSelf
                            ? 'bg-[#222936] border-[#D4A14A]/60'
                            : 'bg-[#151920] border-[#2D333D]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center border-2 shrink-0 font-bold text-[11px]"
                            style={{
                              borderColor: p.accentColor,
                              backgroundColor: `${p.accentColor}26`,
                              color: '#F2F4F7',
                            }}
                          >
                            {p.avatarDataUrl ? (
                              <img
                                src={p.avatarDataUrl}
                                alt={p.name}
                                className="w-full h-full rounded-full object-cover"
                              />
                            ) : (
                              (p.name.trim()[0] || '?').toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[#F2F4F7] truncate">
                                {p.name}
                              </span>
                              {p.isHost && (
                                <span className="inline-flex items-center gap-0.5 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#D4A14A]/20 text-[#D4A14A]">
                                  <Crown className="w-2.5 h-2.5" />
                                  Host
                                </span>
                              )}
                              {isSelf && (
                                <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-[#2A3140] text-[#CBD5E1]">
                                  You
                                </span>
                              )}
                              {p.isBot && (
                                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#1E3A5F] text-[#93C5FD]">
                                  Bot · {p.botDifficulty ?? 'med'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-[#9DA5B4]">
                              <span
                                className="w-2 h-2 rounded-full inline-block"
                                style={{ backgroundColor: p.accentColor }}
                              />
                              <span className="truncate">{tokenMeta?.label ?? p.tokenShape}</span>
                              <span>·</span>
                              <span
                                className={
                                  p.connectionStatus === 'reconnecting'
                                    ? 'text-[#FCD34D]'
                                    : 'text-[#6EE7B7]'
                                }
                              >
                                {p.isBot
                                  ? 'AI Ready'
                                  : p.connectionStatus === 'reconnecting'
                                    ? 'Reconnecting'
                                    : 'Online'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {isHost && p.isBot && (
                          <button
                            type="button"
                            onClick={() => onRemovePlayerP2P(p.id)}
                            aria-label={`Remove ${p.name}`}
                            className="p-1 text-[#9DA5B4] hover:text-[#FCA5A5] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {openSeats > 0 && (
                    <div className="px-3 py-2 rounded-lg border border-dashed border-[#2D333D] text-[11px] text-[#7E8796] text-center">
                      {openSeats} open {openSeats === 1 ? 'seat' : 'seats'} · Share invite link or add a bot
                    </div>
                  )}
                </div>

                {isHost && openSeats > 0 && (
                  <div className="flex items-center gap-2 pt-2 border-t border-[#2D333D]">
                    <select
                      aria-label="New bot difficulty"
                      value={botDiffPick}
                      onChange={(e) => setBotDiffPick(e.target.value as BotDifficulty)}
                      className="flex-1 bg-[#151920] border border-[#2D333D] rounded-lg px-2.5 py-1.5 text-xs text-[#F2F4F7]"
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
              </div>
            ) : activeTab === 'p2p' || activeTab === 'cloud' ? (
              <div className={`${mobileSection === 'players' ? 'block' : 'hidden md:block'} space-y-3 bg-[#1B2029] p-4 rounded-xl border border-[#2D333D]`}>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#D4A14A]">
                  {activeTab === 'cloud'
                    ? 'Create or Join Cloud Hosted Room'
                    : 'Create or Join Private Room'}
                </div>
                <p className="text-xs text-[#9DA5B4]">
                  {activeTab === 'cloud'
                    ? 'Authoritative Cloudflare Durable Object room over WebSockets—zero NAT/relay issues, server-side dice RNG, and instant auction sequencing.'
                    : 'Enter a shared room code to join friends directly over WebRTC—or use the generated code and share the invite link once inside.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={slugInput}
                    aria-label="Room ID"
                    onChange={(e) => {
                      onClearP2PSearch();
                      setSlugInput(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''));
                    }}
                    placeholder="room-code"
                    className="flex-1 min-w-[140px] bg-[#151920] border border-[#2D333D] rounded-lg px-3 py-2 text-xs font-mono text-[#F2F4F7] focus:outline-none focus:border-[#D4A14A]"
                  />
                  <button
                    type="button"
                    disabled={p2pSearchState?.status === 'searching'}
                    onClick={() =>
                      activeTab === 'cloud'
                        ? onCreateCloud(slugInput || roomSlug)
                        : onCreateP2P(slugInput || roomSlug)
                    }
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create</span>
                  </button>
                  <button
                    type="button"
                    disabled={p2pSearchState?.status === 'searching'}
                    onClick={() =>
                      activeTab === 'cloud'
                        ? onJoinCloud(slugInput || roomSlug)
                        : onJoinP2P(slugInput || roomSlug)
                    }
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#262C38] text-[#F2F4F7] border border-[#3B4354] hover:border-[#D4A14A] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      {p2pSearchState?.status === 'searching' ? 'Searching…' : 'Join'}
                    </span>
                  </button>
                </div>
                {p2pSearchState?.status === 'not_found' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#2A2015] border border-[#D4A14A]/50 px-3 py-2 text-xs text-[#FDE68A]">
                    <span>
                      No lobby found for <strong className="font-mono">#{p2pSearchState.slug}</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={onClearP2PSearch}
                      className="px-2 py-1 rounded bg-[#151920] text-[#9DA5B4] hover:text-[#F2F4F7] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                <p className="text-[10px] text-[#7E8796]">
                  Names, colors, and 3D pieces lock automatically once claimed by another player in the room.
                </p>
              </div>
            ) : null}

            {/* Your Profile & 3D Token Picker (always editable, shows locked/taken status inside P2P) */}
            <div className={`${mobileSection === 'profile' ? 'block' : 'hidden md:block'} space-y-2.5 bg-[#1B2029] p-4 rounded-xl border border-[#2D333D]`}>
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                  Your Profile &amp; 3D Piece
                </div>
                {inP2PRoom && (
                  <span className="text-[10px] text-[#7E8796]">Unique per player</span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <label
                  title="Change avatar image"
                  aria-label="Change avatar image"
                  className="group relative w-11 h-11 rounded-full flex items-center justify-center border-2 cursor-pointer overflow-hidden shrink-0"
                  style={{ borderColor: profile.accentColor, backgroundColor: '#151920' }}
                >
                  {profile.avatarDataUrl ? (
                    <img
                      src={profile.avatarDataUrl}
                      alt="Avatar"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span
                      className="font-display font-bold text-sm"
                      style={{ color: profile.accentColor }}
                    >
                      {(nameDraft || profile.name || 'P').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
                  >
                    <Pencil className="w-4 h-4 text-white drop-shadow" />
                  </span>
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
                <div className="flex-1 flex gap-1.5 min-w-0">
                  <input
                    type="text"
                    maxLength={20}
                    value={nameDraft}
                    placeholder="Display name"
                    aria-label="Display name"
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      setNameError(null);
                    }}
                    onBlur={() => {
                      if (nameDraftDirty) commitName(nameDraft);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.currentTarget.blur();
                        commitName(nameDraft);
                      }
                    }}
                    className={`flex-1 min-w-0 bg-[#151920] border rounded-lg px-3 py-2 text-sm text-[#F2F4F7] focus:outline-none ${
                      nameError || nameDraftOwner
                        ? 'border-[#EF4444]'
                        : 'border-[#2D333D] focus:border-[#D4A14A]'
                    }`}
                  />
                  {nameDraftDirty && (
                    <button
                      type="button"
                      onClick={() => commitName(nameDraft)}
                      disabled={Boolean(nameDraftOwner)}
                      className="px-2.5 py-2 rounded-lg text-xs font-semibold bg-[#D4A14A] text-[#16191F] disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      Save
                    </button>
                  )}
                </div>
              </div>
              {(nameError || nameDraftOwner) && (
                <p className="text-[11px] text-[#FCA5A5]">
                  {nameError ?? `Name already taken by ${nameDraftOwner}.`}
                </p>
              )}
              {avatarError && <p className="text-[11px] text-[#FCA5A5]">{avatarError}</p>}

              {/* Color Swatches with Taken Locks */}
              <div className="flex flex-wrap gap-2 pt-1">
                {PLAYER_ACCENT_COLORS.map((hex) => {
                  const takenBy = taken.colors.get(hex.toLowerCase());
                  const selected = profile.accentColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      disabled={Boolean(takenBy)}
                      aria-label={
                        takenBy ? `Color ${hex} taken by ${takenBy}` : `Select color ${hex}`
                      }
                      title={takenBy ? `Taken by ${takenBy}` : 'Pick color'}
                      onClick={() => onUpdateProfile({ ...profile, accentColor: hex })}
                      className={`relative w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                        takenBy
                          ? 'opacity-30 cursor-not-allowed'
                          : selected
                            ? 'ring-2 ring-white scale-110 cursor-pointer'
                            : 'opacity-85 hover:opacity-100 cursor-pointer'
                      }`}
                      style={{ backgroundColor: hex }}
                    >
                      {takenBy && <Lock className="w-3 h-3 text-white drop-shadow" />}
                      {!takenBy && selected && (
                        <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 3D Medallion Rim Finishes with Taken Badges */}
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {TOKEN_OPTIONS.map((t) => {
                  const takenBy = taken.tokens.get(t.id);
                  const selected = profile.tokenShape === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={Boolean(takenBy)}
                      onClick={() => onUpdateProfile({ ...profile, tokenShape: t.id })}
                      className={`px-2.5 py-1.5 rounded-lg text-left text-xs border transition-colors ${
                        takenBy
                          ? 'bg-[#181C24] border-[#3A4150] text-[#94A3B8] cursor-not-allowed'
                          : selected
                            ? 'bg-[#262C38] border-[#D4A14A] text-[#F2F4F7] cursor-pointer'
                            : 'bg-[#151920] border-[#2D333D] text-[#9DA5B4] hover:text-[#F2F4F7] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-black/30 shadow-inner"
                            style={{
                              background: `radial-gradient(circle at 35% 35%, ${t.inlayHex}, ${t.rimHex})`,
                            }}
                          />
                          <span className={`font-semibold truncate ${takenBy ? 'line-through decoration-[#64748B]' : ''}`}>
                            {t.label}
                          </span>
                        </span>
                        {takenBy && <Lock className="w-3 h-3 shrink-0 text-[#D4A14A]/80" />}
                      </div>
                      <div className={`text-[10px] truncate pl-[18px] ${takenBy ? 'text-[#CBD5E1]' : 'opacity-75'}`}>
                        {takenBy ? `Taken · ${takenBy}` : t.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Local Seats (when Local tab) + House Rules Configurator */}
          <div className={`${mobileSection === 'profile' ? 'hidden md:block' : 'block'} space-y-3`}>
            {!inP2PRoom && activeTab === 'local' && (
              <div className={`${mobileSection === 'players' ? 'block' : 'hidden md:block'} space-y-2 bg-[#1B2029] p-3.5 rounded-xl border border-[#2D333D]`}>
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                  <span>Local Seats &amp; Bots</span>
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
                    const seatColor =
                      idx === 0
                        ? profile.accentColor
                        : PLAYER_ACCENT_COLORS[idx % PLAYER_ACCENT_COLORS.length];
                    const isDup = localDuplicateNames.has(
                      normalizeLobbyName(seat.name).toLowerCase()
                    );
                    return (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: seatColor }}
                        />
                        <input
                          type="text"
                          maxLength={18}
                          value={seat.name}
                          aria-label={`Seat ${idx + 1} name`}
                          onChange={(e) => updateSeat(idx, { name: e.target.value })}
                          className={`flex-1 min-w-0 bg-[#151920] border rounded px-2 py-1 text-xs text-[#F2F4F7] ${
                            isDup ? 'border-[#EF4444]' : 'border-[#2D333D]'
                          }`}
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
                                : 'bg-[#151920] border-[#2D333D] text-[#9DA5B4]'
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
                {localDuplicateNames.size > 0 && (
                  <p className="text-[11px] text-[#FCA5A5]">
                    Duplicate names detected — duplicate seats will be renamed automatically.
                  </p>
                )}
              </div>
            )}

            <div className={`${mobileSection === 'rules' ? 'block' : 'hidden md:block'} space-y-2`}>
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#9DA5B4]">
                <span>House Rules</span>
                {!isHost && inP2PRoom && (
                  <span className="text-[10px] text-[#D4A14A] normal-case tracking-normal">
                    Controlled by host ({hostPlayer?.name ?? 'Host'})
                  </span>
                )}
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

            <div className={`${mobileSection === 'rules' ? 'block' : 'hidden md:block'} space-y-2.5 bg-[#1B2029] p-3.5 rounded-xl border border-[#2D333D]`}>
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9DA5B4]">Starting Cash</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatMoney(activeRules.startingCash)}
                  </span>
                </div>
                <input
                  type="range"
                  min={10000}
                  max={50000}
                  step={1000}
                  disabled={!isHost}
                  value={activeRules.startingCash}
                  onChange={(e) => patchRule({ startingCash: Number(e.target.value) })}
                  className="vp-slider w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9DA5B4]">Payday Salary</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatMoney(activeRules.paydaySalary)}
                  </span>
                </div>
                <input
                  type="range"
                  min={1000}
                  max={5000}
                  step={250}
                  disabled={!isHost}
                  value={activeRules.paydaySalary}
                  onChange={(e) => patchRule({ paydaySalary: Number(e.target.value) })}
                  className="vp-slider w-full"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9DA5B4]">Auction Start</span>
                    <span className="font-mono font-bold tabular-nums">
                      {activeRules.auctionStartPercent ?? 10}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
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
                      className="bg-[#151920] border border-[#2D333D] rounded px-1 py-0.5 text-[10px] font-mono text-[#F2F4F7]"
                    >
                      {AUCTION_PERCENTS.map((pct) => (
                        <option key={pct} value={pct}>
                          {pct}%
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9DA5B4]">Auction Time</span>
                    <span className="font-mono font-bold tabular-nums">
                      {activeRules.auctionDurationSec ?? DEFAULT_AUCTION_DURATION_SEC}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={30}
                    step={5}
                    disabled={!isHost}
                    aria-label="Auction time limit seconds"
                    value={activeRules.auctionDurationSec ?? DEFAULT_AUCTION_DURATION_SEC}
                    onChange={(e) => patchRule({ auctionDurationSec: Number(e.target.value) })}
                    className="vp-slider w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9DA5B4]">Max Trade Gap</span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatMoney(activeRules.maxTradeValueGap ?? DEFAULT_MAX_TRADE_GAP)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25000}
                    step={500}
                    disabled={!isHost}
                    aria-label="Max trade value gap"
                    value={activeRules.maxTradeValueGap ?? DEFAULT_MAX_TRADE_GAP}
                    onChange={(e) => patchRule({ maxTradeValueGap: Number(e.target.value) })}
                    className="vp-slider w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#9DA5B4]">Mortgage Expiry</span>
                    <span className="font-mono font-bold tabular-nums">
                      {activeRules.mortgageExpiryTurns ?? DEFAULT_MORTGAGE_EXPIRY_TURNS} turns
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={16}
                    step={1}
                    disabled={!isHost}
                    aria-label="Mortgage expiry turns"
                    value={activeRules.mortgageExpiryTurns ?? DEFAULT_MORTGAGE_EXPIRY_TURNS}
                    onChange={(e) => patchRule({ mortgageExpiryTurns: Number(e.target.value) })}
                    className="vp-slider w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 pt-1 text-[11px]">
                {(
                  [
                    ['doublePaydayExact', '2× Payday exact'],
                    ['cashbackJackpot', 'Casino jackpot pot'],
                    ['auctionsEnabled', 'Mandatory auctions'],
                    ['evenBuildRule', 'Even-build rule'],
                    ['allowMultipleBuildsPerTurn', 'Multi-build per turn'],
                    ['taxAuditRent', 'Collect rent in Jail'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-[#CBD5E1]">{label}</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={activeRules[key]}
                      onChange={(e) => patchRule({ [key]: e.target.checked })}
                      className="accent-[#D4A14A] w-3.5 h-3.5"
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
                  onChange={(e) =>
                    patchRule({ turnTimerSec: Number(e.target.value) as 0 | 30 | 60 | 90 })
                  }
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
        <div className="px-4 md:px-6 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] md:py-4 border-t border-[#2D333D] flex flex-wrap items-center justify-between gap-2.5 md:gap-3 bg-[#12161C]">
          <span className="hidden md:inline text-[11px] text-[#9DA5B4]">
            {inP2PRoom && !isHost
              ? `Waiting for ${hostPlayer?.name ?? 'host'} to start the match…`
              : 'Drag to orbit · Scroll to zoom · Click any 3D tile for deed details · Press H to hide HUD'}
          </span>
          {!inP2PRoom ? (
            activeTab === 'p2p' || activeTab === 'cloud' ? (
              <div className="flex w-full md:w-auto gap-2">
                <button
                  type="button"
                  disabled={p2pSearchState?.status === 'searching'}
                  onClick={() =>
                    activeTab === 'cloud'
                      ? onCreateCloud(slugInput || roomSlug)
                      : onCreateP2P(slugInput || roomSlug)
                  }
                  className="flex-1 md:flex-initial min-h-[44px] md:min-h-0 flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Room</span>
                </button>
                <button
                  type="button"
                  disabled={p2pSearchState?.status === 'searching'}
                  onClick={() =>
                    activeTab === 'cloud'
                      ? onJoinCloud(slugInput || roomSlug)
                      : onJoinP2P(slugInput || roomSlug)
                  }
                  className="flex-1 md:flex-initial min-h-[44px] md:min-h-0 flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold bg-[#262C38] text-[#F2F4F7] border border-[#3B4354] hover:border-[#D4A14A] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  <span>
                    {p2pSearchState?.status === 'searching' ? 'Searching…' : 'Join Room'}
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={() => onStartLocal(localSeats.slice(0, localCount), rules)}
                className="w-full md:w-auto min-h-[44px] md:min-h-0 flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg text-sm font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Match</span>
              </button>
            )
          ) : (
            <button
              type="button"
              data-start="true"
              disabled={!isHost || roomState.players.length < 2}
              onClick={onStartP2P}
              className="w-full md:w-auto min-h-[44px] md:min-h-0 flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg text-sm font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {!isHost
                  ? 'Waiting for host…'
                  : roomState.players.length < 2
                    ? 'Need 2+ players'
                    : `Start ${roomState.mode === 'cloud' ? 'Cloud' : 'P2P'} Match (${roomState.players.length})`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
