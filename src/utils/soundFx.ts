class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private correctAudio: HTMLAudioElement | null = null;
  private wrongAudio: HTMLAudioElement | null = null;

  constructor() {
    try {
      const saved = localStorage.getItem('lequiz_muted');
      if (saved === 'true') this.muted = true;
    } catch {
      // ignore storage errors
    }

    if (typeof window !== 'undefined') {
      this.correctAudio = new Audio('/assets/aistudio/bonne_reponse_5032273d.mp3');
      this.correctAudio.preload = 'auto';
      this.correctAudio.volume = 0.75;

      this.wrongAudio = new Audio('/assets/aistudio/mauvaise_reponse_246c25bf.mp3');
      this.wrongAudio.preload = 'auto';
      this.wrongAudio.volume = 0.75;
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.muted) {
      this.getCtx();
    }
    this.correctAudio?.load();
    this.wrongAudio?.load();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
    if (val) {
      if (this.correctAudio) {
        this.correctAudio.pause();
        this.correctAudio.currentTime = 0;
      }
      if (this.wrongAudio) {
        this.wrongAudio.pause();
        this.wrongAudio.currentTime = 0;
      }
    }
    try {
      localStorage.setItem('lequiz_muted', String(val));
    } catch {
      // ignore
    }
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainVal = 0.12,
    delay = 0,
    endFreq?: number,
  ) {
    const ctx = this.getCtx();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainVal, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  public playCountdownTick(step: number) {
    const baseFreq = step === 3 ? 523.25 : step === 2 ? 659.25 : 783.99;
    this.tone(baseFreq, 0.18, 'triangle', 0.16, 0);
    this.tone(baseFreq * 2, 0.14, 'sine', 0.07, 0.01);
  }

  public playQuestionStart() {
    this.tone(392, 0.09, 'triangle', 0.11, 0);
    this.tone(523.25, 0.09, 'triangle', 0.11, 0.08);
    this.tone(659.25, 0.16, 'triangle', 0.12, 0.16);
  }

  public playTick(urgent = false) {
    if (urgent) {
      this.tone(880, 0.055, 'square', 0.05, 0, 740);
    } else {
      this.tone(420, 0.035, 'sine', 0.03, 0);
    }
  }

  public playCorrect() {
    if (this.muted) return;
    if (this.wrongAudio) {
      this.wrongAudio.pause();
      this.wrongAudio.currentTime = 0;
    }
    if (this.correctAudio) {
      this.correctAudio.currentTime = 0;
      this.correctAudio.play().catch(() => {
        this.playCorrectFallback();
      });
      return;
    }
    this.playCorrectFallback();
  }

  private playCorrectFallback() {
    this.tone(523.25, 0.11, 'triangle', 0.12, 0);
    this.tone(659.25, 0.11, 'triangle', 0.12, 0.09);
    this.tone(783.99, 0.14, 'triangle', 0.13, 0.18);
    this.tone(1046.5, 0.28, 'triangle', 0.14, 0.27);
  }

  public playWrong() {
    if (this.muted) return;
    if (this.correctAudio) {
      this.correctAudio.pause();
      this.correctAudio.currentTime = 0;
    }
    if (this.wrongAudio) {
      this.wrongAudio.currentTime = 0;
      this.wrongAudio.play().catch(() => {
        this.playWrongFallback();
      });
      return;
    }
    this.playWrongFallback();
  }

  private playWrongFallback() {
    this.tone(240, 0.14, 'sawtooth', 0.06, 0, 190);
    this.tone(180, 0.22, 'sawtooth', 0.06, 0.13, 140);
  }

  public playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    const delays = [0, 0.1, 0.2, 0.3, 0.46, 0.58];
    const durs = [0.1, 0.1, 0.1, 0.15, 0.1, 0.42];
    notes.forEach((f, i) => {
      this.tone(f, durs[i], 'triangle', 0.13, delays[i]);
    });
  }
}

export const soundFx = new SoundEngine();
