class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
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
}

export const soundEngine = new SoundEngine();
