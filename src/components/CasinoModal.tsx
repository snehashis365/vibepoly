import { useEffect, useRef, useState } from 'react';
import { Dices, Sparkles, X } from 'lucide-react';
import { formatINR } from '../game/currency';
import {
  CASINO_MAX_BET,
  CASINO_MIN_BET,
  calculateCasinoPayout,
  calculateCasinoWinChancePercent,
  getCasinoMultiplier,
} from '../game/rules';
import type { PlayerState } from '../game/types';
import { SpecialTileArt } from './SpecialTileArt';

interface CasinoModalProps {
  player: PlayerState;
  canAct: boolean;
  onPlay: (chosenNumbers: number[], bet: number, rolledDie: number) => void;
  onSkip: () => void;
}

const BET_CHIPS = [100, 250, 500, 1000, 2500];

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [[26, 26], [74, 74]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[26, 26], [74, 26], [26, 50], [74, 50], [26, 74], [74, 74]],
};

function DieFaceIcon({ value, size = 40, highlight = false }: { value: number; size?: number; highlight?: boolean }) {
  const pips = PIP_COORDS[value] ?? PIP_COORDS[1];
  return (
    <svg
      viewBox="0 0 100 100"
      style={{ width: size, height: size }}
      className="shrink-0"
      aria-hidden
    >
      <rect
        x="5"
        y="5"
        width="90"
        height="90"
        rx="20"
        fill={highlight ? '#FEF08A' : '#F8FAFC'}
        stroke={highlight ? '#CA8A04' : '#334155'}
        strokeWidth="6"
      />
      {pips.map(([cx, cy], i) => (
        <circle
          key={i}
          cx={cx}
          cy={cy}
          r={value === 1 ? 11 : 9}
          fill={value === 1 ? '#DC2626' : '#0F172A'}
        />
      ))}
    </svg>
  );
}

export function CasinoModal({ player, canAct, onPlay, onSkip }: CasinoModalProps) {
  const maxBet = Math.min(CASINO_MAX_BET, Math.max(0, player.cash));
  const defaultBet = Math.min(maxBet, 500);

  const [picked, setPicked] = useState<number[]>([6]);
  const [bet, setBet] = useState<number>(defaultBet > 0 ? defaultBet : CASINO_MIN_BET);
  const [rolling, setRolling] = useState(false);
  const [previewDie, setPreviewDie] = useState(6);
  const [result, setResult] = useState<{
    die: number;
    won: boolean;
    netDelta: number;
    picks: number[];
    bet: number;
  } | null>(null);
  const rollTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rollTimeoutRef.current !== null) {
        window.clearTimeout(rollTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!rolling) return;
    const tick = window.setInterval(() => {
      setPreviewDie((prev) => ((prev + Math.floor(Math.random() * 5)) % 6) + 1);
    }, 85);
    return () => window.clearInterval(tick);
  }, [rolling]);

  const toggleNumber = (n: number) => {
    if (rolling || result || !canAct) return;
    setPicked((prev) => {
      if (prev.includes(n)) {
        return prev.length === 1 ? prev : prev.filter((v) => v !== n);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), n];
      }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const validBet = Math.max(0, Math.min(maxBet, Math.floor(bet)));
  const pickCount = picked.length;
  const mult = getCasinoMultiplier(pickCount);
  const chancePct = calculateCasinoWinChancePercent(pickCount);
  const grossPayout = calculateCasinoPayout(validBet, pickCount);
  const netProfit = Math.max(0, grossPayout - validBet);
  const canPlayNow = canAct && !rolling && !result && validBet >= 10 && player.cash >= validBet && pickCount >= 1;

  const handleRoll = () => {
    if (!canPlayNow) return;
    const finalDie = Math.floor(Math.random() * 6) + 1;
    const snapshotPicks = [...picked];
    const snapshotBet = validBet;
    setRolling(true);

    if (rollTimeoutRef.current !== null) {
      window.clearTimeout(rollTimeoutRef.current);
    }
    rollTimeoutRef.current = window.setTimeout(() => {
      rollTimeoutRef.current = null;
      const won = snapshotPicks.includes(finalDie);
      const payout = won ? calculateCasinoPayout(snapshotBet, snapshotPicks.length) : 0;
      const netDelta = won ? payout - snapshotBet : -snapshotBet;
      setPreviewDie(finalDie);
      setRolling(false);
      setResult({ die: finalDie, won, netDelta, picks: snapshotPicks, bet: snapshotBet });
    }, 820);
  };

  const handleFinishResult = () => {
    if (!result) return;
    onPlay(result.picks, result.bet, result.die);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4 bg-black/65 backdrop-blur-[3px]">
      <div className="vp-modal-in w-full max-w-[440px] max-h-[90dvh] overflow-y-auto rounded-t-2xl md:rounded-2xl pb-[env(safe-area-inset-bottom)] md:pb-0 bg-[#1A1328] border-t-2 border-x-2 md:border-2 border-[#FACC15]/70 shadow-2xl text-[#F8FAFC]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#3B0764] via-[#581C87] to-[#3B0764] border-b border-[#FACC15]/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SpecialTileArt kind="cashback" size={44} />
            <div>
              <h2 className="font-display font-extrabold text-lg tracking-tight text-[#FEF08A] leading-tight">
                VibePoly Casino
              </h2>
              <p className="text-[11px] text-[#E9D5FF]">
                {canAct
                  ? 'Your Casino Turn · Pick 1–3 lucky numbers & roll 1 die'
                  : `${player.name} is at the Casino`}
              </p>
            </div>
          </div>
          {canAct && !rolling && !result && (
            <button
              type="button"
              onClick={onSkip}
              aria-label="Skip Casino"
              className="p-1.5 rounded-lg text-[#D8B4FE] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {!canAct ? (
            <div className="py-6 text-center space-y-2">
              <Dices className="w-10 h-10 text-[#FACC15] mx-auto animate-pulse" />
              <p className="text-sm font-semibold text-[#F8FAFC]">
                Waiting for {player.name} to play at the Casino…
              </p>
            </div>
          ) : result ? (
            /* Result reveal */
            <div className="py-3 text-center space-y-3">
              <div className="flex justify-center">
                <DieFaceIcon value={result.die} size={74} highlight={result.won} />
              </div>
              <div className="space-y-1">
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide ${
                    result.won
                      ? 'bg-[#052E16] border border-[#22C55E] text-[#86EFAC]'
                      : 'bg-[#450A0A] border border-[#EF4444] text-[#FCA5A5]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{result.won ? 'You Won!' : 'No Luck This Time'}</span>
                </div>
                <p className="text-2xl font-mono font-extrabold text-[#FEF08A]">
                  {result.won ? `+${formatINR(result.netDelta)}` : formatINR(result.netDelta)}
                </p>
                <p className="text-xs text-[#CBD5E1]">
                  Rolled <strong className="text-white">{result.die}</strong> · You picked{' '}
                  <strong className="text-[#FDE047]">{result.picks.join(', ')}</strong> on a{' '}
                  {formatINR(result.bet)} bet
                </p>
              </div>
              <button
                type="button"
                onClick={handleFinishResult}
                className="w-full py-2.5 rounded-xl font-bold text-sm bg-[#FACC15] text-[#1E1B4B] hover:bg-[#FDE047] cursor-pointer"
              >
                Continue
              </button>
            </div>
          ) : (
            <>
              {/* Step 1: Pick 1–3 numbers */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#D8B4FE]">
                  <span>1. Pick up to 3 numbers</span>
                  <span className="font-mono text-[#FEF08A]">{pickCount} / 3 picked</span>
                </div>
                <div className="grid grid-cols-6 gap-2">
                  {[1, 2, 3, 4, 5, 6].map((n) => {
                    const active = picked.includes(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={rolling}
                        onClick={() => toggleNumber(n)}
                        className={`p-1.5 rounded-xl border-2 flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          active
                            ? 'bg-[#581C87] border-[#FACC15] scale-105 shadow-lg'
                            : 'bg-[#251B38] border-[#3B2F52] opacity-80 hover:opacity-100'
                        }`}
                      >
                        <DieFaceIcon value={n} size={34} highlight={active} />
                        <span className={`text-[11px] font-mono font-bold ${active ? 'text-[#FEF08A]' : 'text-[#CBD5E1]'}`}>
                          {n}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Wager */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#D8B4FE]">
                  <span>2. Place your wager</span>
                  <span className="font-mono text-[#86EFAC]">Cash: {formatINR(player.cash)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BET_CHIPS.map((amt) => {
                    const disabled = amt > maxBet || rolling;
                    const selected = validBet === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        disabled={disabled}
                        onClick={() => setBet(amt)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border transition-colors ${
                          disabled
                            ? 'bg-[#1F172E] border-[#2E2442] text-[#64748B] cursor-not-allowed'
                            : selected
                              ? 'bg-[#FACC15] border-[#FDE047] text-[#1E1B4B] cursor-pointer'
                              : 'bg-[#2B2040] border-[#4C3970] text-[#F8FAFC] hover:border-[#FACC15] cursor-pointer'
                        }`}
                      >
                        {formatINR(amt)}
                      </button>
                    );
                  })}
                </div>
                {maxBet >= 100 && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <input
                      type="range"
                      min={100}
                      max={Math.max(100, maxBet)}
                      step={50}
                      value={validBet || 100}
                      disabled={rolling}
                      aria-label="Casino wager amount"
                      onChange={(e) => setBet(Number(e.target.value))}
                      className="vp-slider flex-1"
                    />
                    <span className="font-mono font-bold text-xs text-[#FEF08A] w-20 text-right">
                      {formatINR(validBet)}
                    </span>
                  </div>
                )}
              </div>

              {/* Live Odds & Payout Summary */}
              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-[#120D1D] border border-[#3B2F52] text-center">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A78BFA]">Chance</div>
                  <div className="font-mono font-extrabold text-sm text-[#F8FAFC]">{chancePct}%</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A78BFA]">Payout</div>
                  <div className="font-mono font-extrabold text-sm text-[#FACC15]">{mult}×</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#A78BFA]">Profit</div>
                  <div className="font-mono font-extrabold text-sm text-[#4ADE80]">
                    +{formatINR(netProfit)}
                  </div>
                </div>
              </div>

              {/* Roll Action */}
              <div className="flex items-center gap-2">
                {rolling ? (
                  <div className="flex-1 flex items-center justify-center gap-3 py-2.5 rounded-xl bg-[#3B0764] border border-[#FACC15]">
                    <DieFaceIcon value={previewDie} size={28} highlight />
                    <span className="font-bold text-sm text-[#FEF08A]">Rolling die…</span>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={onSkip}
                      className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#2B2040] border border-[#4C3970] text-[#CBD5E1] hover:text-white cursor-pointer"
                    >
                      Skip
                    </button>
                    <button
                      type="button"
                      disabled={!canPlayNow}
                      onClick={handleRoll}
                      className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-extrabold text-sm bg-gradient-to-r from-[#FACC15] to-[#F59E0B] text-[#1E1B4B] hover:brightness-105 disabled:opacity-40 cursor-pointer"
                    >
                      <Dices className="w-4 h-4" />
                      <span>Roll Die · Bet {formatINR(validBet)}</span>
                    </button>
                  </>
                )}
              </div>
              {player.cash < 10 && (
                <p className="text-center text-[11px] text-[#FCA5A5]">
                  Not enough cash to place a bet — click Skip to continue.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
