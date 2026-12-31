import { getSoundboardClip } from '../game/soundboardData';

const PENALTY_SFX_STORAGE_KEY = 'vibepoly_penalty_sfx';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private penaltySoundEnabled = true;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingBuffers = new Map<string, Promise<AudioBuffer | null>>();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(PENALTY_SFX_STORAGE_KEY);
        if (stored === 'false') this.penaltySoundEnabled = false;
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setPenaltySoundEnabled(enabled: boolean) {
    this.penaltySoundEnabled = enabled;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(PENALTY_SFX_STORAGE_KEY, String(enabled));
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  isPenaltySoundEnabled(): boolean {
    return this.penaltySoundEnabled;
  }

  private async loadBuffer(soundId: string, url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(soundId);
    if (cached) return cached;
    const inflight = this.loadingBuffers.get(soundId);
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.bufferCache.set(soundId, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(soundId);
      }
    })();
    this.loadingBuffers.set(soundId, promise);
    return promise;
  }

  playSoundboardClip(soundId: string) {
    if (this.muted || typeof window === 'undefined') return;
    const clip = getSoundboardClip(soundId);
    if (!clip) return;
    const resolvedUrl = new URL(clip.file, document.baseURI).href;

    const ctx = this.ensureContext();
    if (ctx) {
      const cached = this.bufferCache.get(soundId);
      if (cached) {
        const src = ctx.createBufferSource();
        src.buffer = cached;
        const gain = ctx.createGain();
        gain.gain.value = 0.72;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start();
        return;
      }
      void this.loadBuffer(soundId, resolvedUrl).then((buf) => {
        if (this.muted || !buf || !this.ctx) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const gain = this.ctx.createGain();
        gain.gain.value = 0.72;
        src.connect(gain);
        gain.connect(this.ctx.destination);
        src.start();
      });
      return;
    }

    try {
      const audio = new Audio(resolvedUrl);
      audio.volume = 0.72;
      void audio.play().catch(() => {});
    } catch {
      // Ignore audio playback failures
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainLevel = 0.08,
    endFreq?: number,
    delay = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainLevel, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playDiceRoll() {
    for (let i = 0; i < 6; i++) {
      const jitter = 0.92 + Math.random() * 0.16;
      this.tone(240 * jitter + i * 25, 0.045, 'square', 0.035, 110, i * 0.085);
    }
    this.tone(170, 0.12, 'triangle', 0.06, 85, 0.62);
    this.tone(220, 0.1, 'triangle', 0.05, 95, 0.78);
  }

  playHop(stepIndex = 0) {
    const pitch = 290 + (stepIndex % 4) * 28;
    this.tone(pitch, 0.065, 'sine', 0.05, 175);
  }

  playCash(positive = true) {
    if (positive) {
      this.tone(660, 0.09, 'triangle', 0.06);
      this.tone(880, 0.16, 'triangle', 0.07, undefined, 0.07);
    } else {
      this.tone(290, 0.12, 'sawtooth', 0.04, 190);
    }
  }

  playBuy() {
    this.tone(523, 0.09, 'triangle', 0.065);
    this.tone(659, 0.09, 'triangle', 0.065, undefined, 0.07);
    this.tone(784, 0.18, 'triangle', 0.075, undefined, 0.14);
  }

  playBuild() {
    this.tone(330, 0.07, 'square', 0.035);
    this.tone(440, 0.07, 'triangle', 0.06, undefined, 0.06);
    this.tone(587, 0.16, 'triangle', 0.07, undefined, 0.12);
  }

  playCard() {
    this.tone(420, 0.08, 'sine', 0.045, 620);
  }

  playAudit() {
    this.tone(260, 0.18, 'sawtooth', 0.05, 165);
    this.tone(180, 0.25, 'sawtooth', 0.05, 120, 0.16);
  }

  playTurnAlert() {
    this.tone(587, 0.11, 'sine', 0.05);
    this.tone(784, 0.18, 'sine', 0.055, undefined, 0.09);
  }

  playTick() {
    this.tone(920, 0.035, 'sine', 0.03);
  }

  playVictory() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, idx) => this.tone(n, 0.28, 'triangle', 0.075, undefined, idx * 0.12));
  }

  playCardSnap() {
    this.tone(360, 0.055, 'triangle', 0.06, 620);
    this.tone(680, 0.04, 'sine', 0.03, 540, 0.025);
  }

  playCardDraw() {
    this.tone(290, 0.065, 'sine', 0.04, 410);
  }

  playCardSkip() {
    this.tone(520, 0.08, 'triangle', 0.06, 260);
    this.tone(260, 0.1, 'sawtooth', 0.035, 190, 0.07);
  }

  playCardReverse() {
    this.tone(340, 0.08, 'triangle', 0.055, 680);
    this.tone(680, 0.09, 'triangle', 0.055, 340, 0.075);
  }

  playWildChime() {
    this.tone(440, 0.1, 'sine', 0.055);
    this.tone(554, 0.1, 'sine', 0.055, undefined, 0.055);
    this.tone(659, 0.12, 'sine', 0.06, undefined, 0.11);
    this.tone(880, 0.2, 'triangle', 0.06, undefined, 0.17);
  }

  playCardPenalty() {
    this.tone(260, 0.1, 'sawtooth', 0.05, 180);
    this.tone(190, 0.14, 'sawtooth', 0.055, 120, 0.09);
  }

  playUnoShout() {
    this.tone(659, 0.08, 'triangle', 0.075);
    this.tone(880, 0.14, 'triangle', 0.08, undefined, 0.07);
    this.tone(1174, 0.22, 'triangle', 0.07, undefined, 0.14);
  }

  playUnoCatch() {
    this.tone(740, 0.07, 'square', 0.045, 980);
    this.tone(520, 0.12, 'sawtooth', 0.05, 320, 0.08);
  }
}

export const soundEngine = new SoundEngine();
