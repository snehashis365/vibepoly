import { useEffect, useState } from 'react';
import { Play, Volume2, VolumeX, X } from 'lucide-react';
import {
  DEFAULT_MATCH_EVENT_SOUNDS,
  SOUNDBOARD_CLIPS,
  SOUNDBOARD_COOLDOWN_MS,
  type EventSoundSlot,
  type MatchEventSounds,
} from '../game/soundboardData';

interface SoundboardPaneProps {
  open: boolean;
  onClose: () => void;
  cooldownUntil: number;
  penaltySoundEnabled: boolean;
  onTogglePenaltySound: () => void;
  matchEventSounds?: MatchEventSounds;
  onSetEventSound: (slot: EventSoundSlot, soundId: string) => void;
  onPlaySound: (soundId: string) => void;
  lastPlayedBanner?: { senderName: string; label: string; ts: number } | null;
}

const EVENT_SLOT_META: Array<{ slot: EventSoundSlot; title: string; hint: string }> = [
  { slot: 'penalty', title: 'Penalty / Jail / Tax', hint: 'Taxes, fines & Tax Audit' },
  { slot: 'lightRent', title: 'Rent < ₹1,000', hint: 'Small rent payouts' },
  { slot: 'heavyRent', title: 'Rent ≥ ₹1,000', hint: 'Big rent payouts' },
  { slot: 'bankrupt', title: 'Bankruptcy', hint: 'Player eliminated' },
];

export function SoundboardPane({
  open,
  onClose,
  cooldownUntil,
  penaltySoundEnabled,
  onTogglePenaltySound,
  matchEventSounds,
  onSetEventSound,
  onPlaySound,
  lastPlayedBanner,
}: SoundboardPaneProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!open || cooldownUntil <= Date.now()) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldownUntil) window.clearInterval(id);
    }, 100);
    return () => window.clearInterval(id);
  }, [open, cooldownUntil]);

  if (!open) return null;

  const remainingMs = Math.max(0, cooldownUntil - now);
  const onCooldown = remainingMs > 0;
  const cooldownPct = Math.min(100, (remainingMs / SOUNDBOARD_COOLDOWN_MS) * 100);
  const resolvedEvents: MatchEventSounds = {
    ...DEFAULT_MATCH_EVENT_SOUNDS,
    ...matchEventSounds,
  };

  const faaaahClips = SOUNDBOARD_CLIPS.filter((c) => c.category === 'faaaah');
  const memeClips = SOUNDBOARD_CLIPS.filter((c) => c.category === 'meme');

  return (
    <aside
      aria-label="Meme Soundboard"
      className="fixed top-14 right-3 z-40 w-[356px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5.5rem)] flex flex-col rounded-2xl bg-[#151920]/95 backdrop-blur-md border border-[#2D333D] shadow-2xl text-[#F2F4F7] overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#262B35] bg-[#1B2029]">
        <div className="flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-[#D4A14A]" />
          <span className="text-xs font-bold tracking-wide uppercase">Meme Soundboard</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse Soundboard"
          className="p-1 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#262B35] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Cooldown & Auto-Penalty Toggle */}
      <div className="px-3.5 py-2 border-b border-[#262B35] space-y-2 bg-[#12161D]/70">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[#E2E8F0]">Auto-play Penalty Memes</div>
            <div className="text-[10px] text-[#94A3B8]">
              Faaaah on penalties &amp; rent ≥ ₹1,000, Vine Boom &lt; ₹1,000
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={penaltySoundEnabled}
            onClick={onTogglePenaltySound}
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
              penaltySoundEnabled
                ? 'bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/40'
                : 'bg-[#262B35] text-[#94A3B8] border border-[#333A46]'
            }`}
          >
            {penaltySoundEnabled ? (
              <>
                <Volume2 className="w-3 h-3" /> ON
              </>
            ) : (
              <>
                <VolumeX className="w-3 h-3" /> OFF
              </>
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="text-[#94A3B8] truncate">
            {lastPlayedBanner
              ? `Last: ${lastPlayedBanner.senderName} played ${lastPlayedBanner.label}`
              : 'Lobby broadcast · 3s cooldown'}
          </span>
          <span
            className={`font-mono font-bold tabular-nums shrink-0 ${
              onCooldown ? 'text-[#F59E0B]' : 'text-[#34D399]'
            }`}
          >
            {onCooldown ? `${(remainingMs / 1000).toFixed(1)}s` : 'Ready'}
          </span>
        </div>
        <div className="h-1 w-full rounded-full bg-[#262B35] overflow-hidden">
          <div
            className="h-full bg-[#D4A14A] transition-all duration-75"
            style={{ width: `${onCooldown ? cooldownPct : 0}%` }}
          />
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Faaaah Variants */}
        <section className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#D4A14A]">
            Faaaah Variants
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {faaaahClips.map((clip) => (
              <button
                key={clip.id}
                type="button"
                disabled={onCooldown}
                onClick={() => onPlaySound(clip.id)}
                className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-left text-[11px] font-semibold border transition-all ${
                  onCooldown
                    ? 'bg-[#1B2029]/60 border-[#262B35] text-[#64748B] cursor-not-allowed'
                    : 'bg-[#1E2430] border-[#333A46] text-[#F2F4F7] hover:border-[#D4A14A] hover:bg-[#262D3B] active:scale-[0.98] cursor-pointer'
                }`}
              >
                <span className="text-sm leading-none">{clip.emoji}</span>
                <span className="truncate">{clip.shortLabel}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Trending & Iconic Memes */}
        <section className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
            Trending &amp; Iconic Memes
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {memeClips.map((clip) => (
              <button
                key={clip.id}
                type="button"
                disabled={onCooldown}
                onClick={() => onPlaySound(clip.id)}
                title={clip.label}
                className={`flex flex-col items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-center text-[10px] font-semibold border transition-all ${
                  onCooldown
                    ? 'bg-[#1B2029]/60 border-[#262B35] text-[#64748B] cursor-not-allowed'
                    : 'bg-[#1E2430] border-[#333A46] text-[#E2E8F0] hover:border-[#D4A14A] hover:bg-[#262D3B] active:scale-[0.98] cursor-pointer'
                }`}
              >
                <span className="text-base leading-none">{clip.emoji}</span>
                <span className="w-full truncate leading-tight">{clip.shortLabel}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Match Event Sound Defaults */}
        <section className="space-y-2 pt-2 border-t border-[#262B35]">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
              Match Event Sounds (Lobby-Wide)
            </div>
            <p className="text-[10px] text-[#64748B]">
              Applies to everyone in this match.
            </p>
          </div>
          <div className="space-y-2">
            {EVENT_SLOT_META.map(({ slot, title, hint }) => (
              <div
                key={slot}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#1B2029] border border-[#262B35] px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#E2E8F0] truncate">{title}</div>
                  <div className="text-[9.5px] text-[#64748B] truncate">{hint}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <select
                    aria-label={`Default sound for ${title}`}
                    value={resolvedEvents[slot]}
                    onChange={(e) => onSetEventSound(slot, e.target.value)}
                    className="max-w-[132px] rounded-md bg-[#12161D] border border-[#333A46] px-1.5 py-1 text-[10.5px] font-medium text-[#F2F4F7] focus:outline-none focus:border-[#D4A14A] cursor-pointer"
                  >
                    {SOUNDBOARD_CLIPS.map((clip) => (
                      <option key={clip.id} value={clip.id}>
                        {clip.emoji} {clip.shortLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={onCooldown}
                    onClick={() => onPlaySound(resolvedEvents[slot])}
                    title="Play for lobby"
                    aria-label={`Play ${title} sound`}
                    className={`p-1.5 rounded-md border ${
                      onCooldown
                        ? 'bg-[#12161D] border-[#262B35] text-[#475569] cursor-not-allowed'
                        : 'bg-[#12161D] border-[#333A46] text-[#D4A14A] hover:border-[#D4A14A] cursor-pointer'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}
