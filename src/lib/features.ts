/**
 * FeatureExtractor — computes 8 gesture features from raw pointer history.
 *
 * These features are sent to the backend POST /api/analyze endpoint.
 * All values are clamped to [0, 1].
 */

export interface GestureFeatures {
  motionEntropy: number;      // how chaotic/unpredictable the movement is
  rhythmConsistency: number;  // how regular/rhythmic the movement is
  hesitation: number;         // low speed, tiny movements, pauses
  pressure: number;           // simulated pressure from speed + acceleration
  recoverySpeed: number;      // how quickly the user returns to calm after bursts
  emotionalDensity: number;   // how much emotional content is packed in
  diffusion: number;          // how spread out the gestures are across the canvas
  fragmentation: number;      // how choppy/disconnected the movement is
}

interface Point {
  x: number;
  y: number;
  time: number;
  speed?: number;
}

function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}

function entropy(values: number[]): number {
  if (values.length < 2) return 0;
  // Bin values into 10 buckets and compute Shannon entropy
  const bins = new Array(10).fill(0);
  for (const v of values) {
    const idx = Math.min(9, Math.floor(v * 10));
    bins[idx]++;
  }
  const n = values.length;
  let ent = 0;
  for (const count of bins) {
    if (count > 0) {
      const p = count / n;
      ent -= p * Math.log2(p);
    }
  }
  return clamp(ent / Math.log2(10)); // normalize by max entropy
}

export class FeatureExtractor {
  private history: Point[] = [];
  private recentIntensities: number[] = [];
  private batchStartTime = 0;
  private readonly windowMs = 3000; // 3-second analysis window

  addPoint(x: number, y: number, time: number): void {
    const prev = this.history.length > 0 ? this.history[this.history.length - 1] : null;
    const speed = prev
      ? Math.sqrt((x - prev.x) ** 2 + (y - prev.y) ** 2) / Math.max(0.001, (time - prev.time) / 1000)
      : 0;

    this.history.push({ x, y, time, speed });

    // Trim to window
    const cutoff = time - this.windowMs;
    while (this.history.length > 0 && this.history[0].time < cutoff) {
      this.history.shift();
    }

    if (this.batchStartTime === 0) this.batchStartTime = time;
  }

  /**
   * Extract all 8 features from the current history window.
   */
  extract(): GestureFeatures {
    const pts = this.history;
    if (pts.length < 3) {
      return {
        motionEntropy: 0, rhythmConsistency: 0.5, hesitation: 0,
        pressure: 0, recoverySpeed: 0.5, emotionalDensity: 0,
        diffusion: 0, fragmentation: 0,
      };
    }

    const speeds = pts.map(p => p.speed ?? 0);
    const maxSpeed = Math.max(...speeds, 1);

    // 1. Motion entropy — entropy of speed distribution
    const normalizedSpeeds = speeds.map(s => s / maxSpeed);
    const motionEntropy = entropy(normalizedSpeeds);

    // 2. Rhythm consistency — coefficient of variation of inter-touch intervals
    const intervals: number[] = [];
    for (let i = 1; i < pts.length; i++) {
      intervals.push(pts[i].time - pts[i - 1].time);
    }
    const meanInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const stdInterval = Math.sqrt(
      intervals.reduce((a, v) => a + (v - meanInterval) ** 2, 0) / intervals.length
    );
    const rhythmConsistency = meanInterval > 0
      ? clamp(1 - (stdInterval / meanInterval))
      : 0.5;

    // 3. Hesitation — ratio of low-speed points
    const lowSpeedThreshold = maxSpeed * 0.1;
    const lowSpeedCount = speeds.filter(s => s < lowSpeedThreshold).length;
    const hesitation = clamp(lowSpeedCount / speeds.length);

    // 4. Pressure — normalized average speed + acceleration
    const avgSpeed = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    const accelerations: number[] = [];
    for (let i = 1; i < speeds.length; i++) {
      accelerations.push(Math.abs(speeds[i] - speeds[i - 1]));
    }
    const avgAccel = accelerations.length > 0
      ? accelerations.reduce((a, b) => a + b, 0) / accelerations.length
      : 0;
    const pressure = clamp((avgSpeed / maxSpeed) * 0.6 + (avgAccel / maxSpeed) * 0.4);

    // 5. Recovery speed — how quickly intensity drops after peaks
    const peakThreshold = maxSpeed * 0.7;
    let recoverySum = 0;
    let recoveryCount = 0;
    for (let i = 1; i < speeds.length; i++) {
      if (speeds[i - 1] > peakThreshold && speeds[i] < peakThreshold * 0.5) {
        recoverySum += 1; // fast recovery
        recoveryCount++;
      } else if (speeds[i - 1] > peakThreshold) {
        recoveryCount++;
      }
    }
    const recoverySpeed = recoveryCount > 0
      ? clamp(recoverySum / recoveryCount + 0.3)
      : 0.5;

    // Track intensity for recovery trend
    this.recentIntensities.push(avgSpeed / maxSpeed);
    if (this.recentIntensities.length > 20) this.recentIntensities.shift();

    // 6. Emotional density — concentration of high-energy points
    const highEnergyCount = speeds.filter(s => s > maxSpeed * 0.5).length;
    const emotionalDensity = clamp(highEnergyCount / speeds.length);

    // 7. Diffusion — spatial spread of the gesture
    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);
    const xRange = Math.max(...xs) - Math.min(...xs);
    const yRange = Math.max(...ys) - Math.min(...ys);
    const screenDiag = Math.sqrt(window.innerWidth ** 2 + window.innerHeight ** 2);
    const spatialSpread = Math.sqrt(xRange ** 2 + yRange ** 2);
    const diffusion = clamp(spatialSpread / screenDiag);

    // 8. Fragmentation — discontinuities in the path
    let discontinuityCount = 0;
    const avgDist = (() => {
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += Math.sqrt((pts[i].x - pts[i - 1].x) ** 2 + (pts[i].y - pts[i - 1].y) ** 2);
      }
      return total / (pts.length - 1);
    })();
    for (let i = 1; i < pts.length; i++) {
      const dist = Math.sqrt((pts[i].x - pts[i - 1].x) ** 2 + (pts[i].y - pts[i - 1].y) ** 2);
      if (dist > avgDist * 3) discontinuityCount++;
    }
    const fragmentation = clamp(discontinuityCount / Math.max(1, pts.length - 1));

    return {
      motionEntropy,
      rhythmConsistency,
      hesitation,
      pressure,
      recoverySpeed,
      emotionalDensity,
      diffusion,
      fragmentation,
    };
  }

  getBatchDuration(): number {
    if (this.history.length < 2) return 0;
    return this.history[this.history.length - 1].time - this.history[0].time;
  }

  reset(): void {
    this.history = [];
    this.batchStartTime = 0;
  }
}
