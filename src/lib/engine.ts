import { noise2D } from './noise';
import { blendColors, COLORS, lerp, lerpColor, RGB, rgbToString } from './color';

// System context encapsulates canvas and dimensions
export interface EngineContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  deltaTime: number;
}

// Co-regulation state from the AI backend
export interface CoRegulationState {
  activation_level: number;
  emotional_stability: number;
  recovery_trend: number;
  relational_behavior: number;
  regulation_capacity: number;
  // Ecology
  turbidity: number;
  stability: number;
  lightPointDensity: number;
  companionMood: number;
  relationshipDepth: number;
}

export const DEFAULT_COREGULATION: CoRegulationState = {
  activation_level: 0,
  emotional_stability: 0.6,
  recovery_trend: 0,
  relational_behavior: 0.5,
  regulation_capacity: 0.5,
  turbidity: 0.3,
  stability: 0.6,
  lightPointDensity: 0.4,
  companionMood: 0.2,
  relationshipDepth: 0.1,
};

// -----------------------------------------------------------------------------
// Tracker: Analyzes child's pointer behavior to extract emotional metrics
// -----------------------------------------------------------------------------
export class PointerTracker {
  x: number = 0;
  y: number = 0;
  lastX: number = 0;
  lastY: number = 0;
  isDown: boolean = false;
  
  // Accumulated history for analysis
  history: {x: number, y: number, time: number}[] = [];
  
  // Emotional parameters extracted in real-time (0 to 1)
  intensity: number = 0;
  calmness: number = 1;
  hesitation: number = 0;

  update(ctx: EngineContext) {
    // Keep 0.2 seconds of history for a smoothed speed reading
    this.history = this.history.filter(p => ctx.time - p.time < 0.2);
    
    if (this.isDown) {
      this.history.push({ x: this.x, y: this.y, time: ctx.time });
    }

    let currentSpeed = 0;
    let distanceCovered = 0;
    
    // Calculate path statistics
    if (this.isDown && this.history.length > 1) {
      const oldest = this.history[0];
      const newest = this.history[this.history.length - 1];
      const dt = Math.max(0.001, newest.time - oldest.time);
      
      const dx = newest.x - oldest.x;
      const dy = newest.y - oldest.y;
      const straightDist = Math.sqrt(dx * dx + dy * dy);
      
      currentSpeed = straightDist / dt;

      // Check path length to detect "frantic scrubbing" (high motion in small area)
      for (let i = 1; i < this.history.length; i++) {
        const p1 = this.history[i - 1];
        const p2 = this.history[i];
        distanceCovered += Math.sqrt((p2.x - p1.x)**2 + (p2.y - p1.y)**2);
      }
      
      const franticEnergy = distanceCovered / dt;
      // We take the max of straight speed and scrub speed to find "energy"
      const effectiveEnergy = Math.max(currentSpeed, franticEnergy);

      if (effectiveEnergy > 800) {
        // High energy, fast or frantic movement
        this.intensity = lerp(this.intensity, 1, 0.1);
        this.calmness = lerp(this.calmness, 0, 0.1);
        this.hesitation = lerp(this.hesitation, 0, 0.1);
      } else if (effectiveEnergy > 100) {
        // Smooth, flowy movement
        this.calmness = lerp(this.calmness, 1, 0.05);
        this.intensity = lerp(this.intensity, 0, 0.05);
        this.hesitation = lerp(this.hesitation, 0, 0.05);
      } else {
        // Holding still or tiny hesitant movements
        this.hesitation = lerp(this.hesitation, 1, 0.08);
        this.intensity = lerp(this.intensity, 0, 0.08);
        this.calmness = lerp(this.calmness, 0, 0.08);
      }
    } else {
      // Natural recovery towards calm when not interacting
      this.calmness = lerp(this.calmness, 1.0, 0.02);
      this.intensity = lerp(this.intensity, 0, 0.03);
      this.hesitation = lerp(this.hesitation, 0, 0.03);
    }

    this.lastX = this.x;
    this.lastY = this.y;
  }
}

// -----------------------------------------------------------------------------
// Particles: The "Emotional Matter" 
// -----------------------------------------------------------------------------
export class Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number = 1.0;
  decayRate: number;
  color: RGB;
  size: number;
  isRoots: boolean;

  constructor(x: number, y: number, vx: number, vy: number, color: RGB, size: number, isRoots: boolean = false) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.color = color;
    this.size = size;
    this.isRoots = isRoots;
    this.decayRate = isRoots ? 0.005 + Math.random() * 0.01 : 0.01 + Math.random() * 0.02;
  }

  update(ctx: EngineContext, targetX: number, targetY: number) {
    this.life -= this.decayRate;
    
    // Add some fluid drag
    this.vx *= 0.95;
    this.vy *= 0.95;
    
    // Swirl logic depending on if it's roots or fluid
    if (this.isRoots) {
      // Roots grow slowly away from center or stay still
      this.x += this.vx * ctx.deltaTime;
      this.y += this.vy * ctx.deltaTime;
    } else {
      // Fluid gets drawn slightly towards lifeform (target) then swirls
      const dx = targetX - this.x;
      const dy = targetY - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist > 100) {
        // gentle pull
        this.vx += (dx / dist) * 20 * ctx.deltaTime;
        this.vy += (dy / dist) * 20 * ctx.deltaTime;
      }
      
      // Noise swirl
      const n = noise2D.noise(this.x * 0.005, this.y * 0.005 + ctx.time * 0.5);
      this.vx += Math.cos(n * Math.PI * 2) * 30 * ctx.deltaTime;
      this.vy += Math.sin(n * Math.PI * 2) * 30 * ctx.deltaTime;

      this.x += this.vx * ctx.deltaTime;
      this.y += this.vy * ctx.deltaTime;
    }
  }

  draw(ctx: EngineContext) {
    if (this.life <= 0) return;
    ctx.ctx.beginPath();
    ctx.ctx.arc(this.x, this.y, Math.max(0, this.size * this.life), 0, Math.PI * 2);
    ctx.ctx.fillStyle = rgbToString(this.color, this.life * (this.isRoots ? 0.4 : 0.8));
    ctx.ctx.fill();
  }
}

// -----------------------------------------------------------------------------
// Lifeform: The central emotional being
// -----------------------------------------------------------------------------
export class Lifeform {
  x: number = 0;
  y: number = 0;
  baseRadius: number = 100;
  currentColor: RGB = COLORS.CALM;
  private coReg: CoRegulationState = DEFAULT_COREGULATION;

  update(ctx: EngineContext, tracker: PointerTracker, coReg?: CoRegulationState) {
    if (coReg) this.coReg = coReg;

    // Smoothly follow the center, but pulled towards interaction
    // Co-regulation: when companion mood is positive, companion drifts toward child
    const pullStrength = 0.1 + this.coReg.relational_behavior * 0.1;
    const retreatFactor = this.coReg.activation_level > 0.7 ? 0.02 : 0; // retreat under high activation

    const targetX = ctx.width / 2
      + (tracker.isDown ? (tracker.x - ctx.width / 2) * pullStrength : 0)
      - (tracker.isDown && retreatFactor > 0 ? (tracker.x - ctx.width / 2) * retreatFactor : 0);

    // Sink under heavy emotional coverage, float when calm
    const sinkOffset = this.coReg.activation_level * 30 - this.coReg.stability * 15;
    const targetY = ctx.height / 2 + sinkOffset
      + (tracker.isDown ? (tracker.y - ctx.height / 2) * pullStrength : 0);

    if (this.x === 0 && this.y === 0) {
      this.x = targetX;
      this.y = targetY;
    }

    this.x = lerp(this.x, targetX, 0.05);
    this.y = lerp(this.y, targetY, 0.05);

    // Determine target color based on tracker + co-regulation
    const targetColor = blendColors([
      { color: COLORS.INTENSE, weight: tracker.intensity * 4 + this.coReg.activation_level * 2 },
      { color: COLORS.CALM, weight: Math.max(0.1, tracker.calmness * 2 + this.coReg.stability * 2) },
      { color: COLORS.HESITANT, weight: tracker.hesitation * 3 + (1 - this.coReg.regulation_capacity) * 2 }
    ]);

    this.currentColor = lerpColor(this.currentColor, targetColor, 0.1);
  }

  draw(ctx: EngineContext, tracker: PointerTracker) {
    const { ctx: c, time } = ctx;
    const coReg = this.coReg;

    // Core breathing mechanics — influenced by both local tracker and co-regulation
    const breathRate = 1 + tracker.intensity * 8 - tracker.hesitation * 0.5
      - coReg.stability * 0.5; // slower breathing when stable
    const breathAmp = 10 + tracker.calmness * 20 - tracker.intensity * 5
      + coReg.emotional_stability * 10; // deeper breaths when emotionally stable

    // Contraction under high activation, expansion when calm
    const contractionFactor = coReg.activation_level > 0.6
      ? 1 - (coReg.activation_level - 0.6) * 0.5
      : 1 + coReg.stability * 0.15;

    const currentRadius = (this.baseRadius + tracker.calmness * 40 - tracker.hesitation * 20
      + Math.sin(time * breathRate) * breathAmp) * contractionFactor;

    c.save();
    c.translate(this.x, this.y);

    // Glow intensity from companion mood and light point density
    const glowBoost = coReg.lightPointDensity * 0.5 + Math.max(0, coReg.companionMood) * 0.3;

    // Draw multiple layers for a glowing, soft effect
    const layers = 3;
    for (let l = 0; l < layers; l++) {
      c.beginPath();

      const points = 80;
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2;

        // Shape noise — more turbulent when activation is high
        const noiseScale = 0.8 + tracker.hesitation * 4 + tracker.intensity * 2
          + coReg.activation_level * 2;
        const noiseAmp = tracker.calmness * 5 + tracker.intensity * 150 + tracker.hesitation * 15
          + coReg.turbidity * 20; // turbid world = more edge distortion
        const speed = time * (0.2 + tracker.intensity * 5 + tracker.hesitation * 1.5
          + coReg.activation_level * 2);

        let n = noise2D.noise(
          Math.cos(angle) * noiseScale + speed,
          Math.sin(angle) * noiseScale + speed
        );

        // Edge vibration under stress
        if (coReg.activation_level > 0.5) {
          n += noise2D.noise(angle * 10 + time * 8, 0) * 0.15;
        }

        // Sharp spikes when intense
        if (tracker.intensity > 0.2) {
          n = Math.pow(Math.abs(n), 0.7) * Math.sign(n);
        }

        let r = currentRadius + n * noiseAmp * (1 - l * 0.2);

        const px = Math.cos(angle) * r;
        const py = Math.sin(angle) * r;

        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }

      c.closePath();

      // Glow and colors — boosted by co-regulation state
      const alpha = 0.15 - l * 0.03 + tracker.intensity * 0.2 + glowBoost * 0.1;
      c.fillStyle = rgbToString(this.currentColor, alpha);
      if (l === 0) {
        c.shadowBlur = 30 + tracker.intensity * 80 + glowBoost * 40;
        c.shadowColor = rgbToString(this.currentColor, 0.8 + glowBoost * 0.2);
      }

      c.fill();
    }

    c.restore();
  }
}
