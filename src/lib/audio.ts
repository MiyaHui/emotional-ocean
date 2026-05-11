/**
 * Ambient audio engine for 情绪海 (Emotional Ocean)
 *
 * Procedural generative audio using Web Audio API.
 * Creates a living ocean soundscape that responds to emotional state.
 *
 * Layers:
 *   1. Deep drone — filtered brown noise, always present
 *   2. Breathing rhythm — gentle sine pulse synced to lifeform
 *   3. Shimmer — high-frequency texture, fades with calmness
 *   4. Touch tones — triggered on emotional substance injection
 */

export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private isPlaying = false;

  // Deep drone
  private droneSource: AudioBufferSourceNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;

  // Breathing
  private breathOsc: OscillatorNode | null = null;
  private breathGain: GainNode | null = null;
  private breathLFO: OscillatorNode | null = null;
  private breathLFOGain: GainNode | null = null;

  // Shimmer
  private shimmerSource: AudioBufferSourceNode | null = null;
  private shimmerGain: GainNode | null = null;
  private shimmerFilter: BiquadFilterNode | null = null;

  // State
  private intensity = 0;
  private calmness = 1;

  /**
   * Initialize audio context. Must be called from a user gesture handler.
   */
  init(): void {
    if (this.ctx) return;

    this.ctx = new AudioContext();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.3; // child-safe volume
    this.masterGain.connect(this.ctx.destination);

    this.createDrone();
    this.createBreathing();
    this.createShimmer();
  }

  /**
   * Resume audio context (required after user interaction).
   */
  resume(): void {
    if (this.ctx?.state === 'suspended') {
      this.ctx.resume();
    }
  }

  /**
   * Start all ambient layers.
   */
  start(): void {
    if (!this.ctx || this.isPlaying) return;
    this.isPlaying = true;

    this.droneSource?.start();
    this.breathOsc?.start();
    this.breathLFO?.start();
    this.shimmerSource?.start();
  }

  /**
   * Update emotional state to drive audio parameters.
   */
  update(intensity: number, calmness: number): void {
    if (!this.ctx || !this.isPlaying) return;

    this.intensity = intensity;
    this.calmness = calmness;

    const now = this.ctx.currentTime;

    // Drone: filter opens with intensity, volume stays constant
    if (this.droneFilter) {
      this.droneFilter.frequency.linearRampToValueAtTime(
        80 + intensity * 300, now + 0.1
      );
    }
    if (this.droneGain) {
      this.droneGain.gain.linearRampToValueAtTime(
        0.15 + intensity * 0.1, now + 0.1
      );
    }

    // Breathing: speed and depth respond to calmness
    if (this.breathLFO) {
      const breathRate = 0.15 + (1 - calmness) * 0.3; // calm = slow, intense = fast
      this.breathLFO.frequency.linearRampToValueAtTime(breathRate, now + 0.2);
    }
    if (this.breathGain) {
      this.breathGain.gain.linearRampToValueAtTime(
        0.04 + calmness * 0.06, now + 0.2
      );
    }

    // Shimmer: louder when calm (sparkling ocean), quieter when intense
    if (this.shimmerGain) {
      this.shimmerGain.gain.linearRampToValueAtTime(
        calmness * 0.03 - intensity * 0.02, now + 0.3
      );
    }
    if (this.shimmerFilter) {
      this.shimmerFilter.frequency.linearRampToValueAtTime(
        3000 + calmness * 4000, now + 0.2
      );
    }
  }

  /**
   * Play a touch tone when emotional substance is injected.
   */
  playTouchTone(energy: number): void {
    if (!this.ctx || !this.isPlaying) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    // Pentatonic scale tones — always pleasant, child-safe
    const pentatonic = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25];
    const freq = pentatonic[Math.floor(Math.random() * pentatonic.length)];

    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.08 + energy * 0.05, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.5 + energy);

    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 2);
  }

  /**
   * Set muted state.
   */
  setMuted(muted: boolean): void {
    if (!this.masterGain) return;
    this.masterGain.gain.linearRampToValueAtTime(
      muted ? 0 : 0.3,
      (this.ctx?.currentTime ?? 0) + 0.3
    );
  }

  /**
   * Clean up all audio resources.
   */
  destroy(): void {
    this.isPlaying = false;
    this.droneSource?.stop();
    this.breathOsc?.stop();
    this.breathLFO?.stop();
    this.shimmerSource?.stop();
    this.ctx?.close();
    this.ctx = null;
  }

  // ── Layer creation ────────────────────────────────────────────────

  private createDrone(): void {
    const ctx = this.ctx!;

    // Brown noise buffer
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 3.5; // boost
    }

    this.droneSource = ctx.createBufferSource();
    this.droneSource.buffer = buffer;
    this.droneSource.loop = true;

    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 120;
    this.droneFilter.Q.value = 0.7;

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.15;

    this.droneSource.connect(this.droneFilter);
    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.masterGain!);
  }

  private createBreathing(): void {
    const ctx = this.ctx!;

    // Carrier: very low sine tone
    this.breathOsc = ctx.createOscillator();
    this.breathOsc.type = 'sine';
    this.breathOsc.frequency.value = 55; // A1 — deep, warm

    // LFO to modulate the gain (breathing rhythm)
    this.breathLFO = ctx.createOscillator();
    this.breathLFO.type = 'sine';
    this.breathLFO.frequency.value = 0.15; // ~6 second breath cycle

    this.breathLFOGain = ctx.createGain();
    this.breathLFOGain.gain.value = 0.06;

    this.breathGain = ctx.createGain();
    this.breathGain.gain.value = 0.05;

    // LFO → breathGain.gain
    this.breathLFO.connect(this.breathLFOGain);
    this.breathLFOGain.connect(this.breathGain.gain);

    this.breathOsc.connect(this.breathGain);
    this.breathGain.connect(this.masterGain!);
  }

  private createShimmer(): void {
    const ctx = this.ctx!;

    // White noise buffer for high-frequency shimmer
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    this.shimmerSource = ctx.createBufferSource();
    this.shimmerSource.buffer = buffer;
    this.shimmerSource.loop = true;

    this.shimmerFilter = ctx.createBiquadFilter();
    this.shimmerFilter.type = 'bandpass';
    this.shimmerFilter.frequency.value = 5000;
    this.shimmerFilter.Q.value = 2;

    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0.02;

    this.shimmerSource.connect(this.shimmerFilter);
    this.shimmerFilter.connect(this.shimmerGain);
    this.shimmerGain.connect(this.masterGain!);
  }
}
