/**
 * POST /api/analyze
 *
 * Receives a batch of gesture features from the client, runs them through
 * a deterministic rule engine, and returns an emotion analysis.  Also
 * persists the updated ecology state in KV.
 *
 * Phase 1 — no external AI calls.  The Workers AI binding is accepted
 * in the environment but unused for now.
 */

import { Hono } from "hono";
import { updateEcology, saveEcology, type EcologyState } from "../storage/ecology";

// ── Types ────────────────────────────────────────────────────────────

export interface GestureFeatureBatch {
  userId: string;
  features: {
    motionEntropy: number;      // [0,1]
    rhythmConsistency: number;  // [0,1]
    hesitation: number;         // [0,1]
    pressure: number;           // [0,1]
    recoverySpeed: number;      // [0,1]
    emotionalDensity: number;   // [0,1]
    diffusion: number;          // [0,1]
    fragmentation: number;      // [0,1]
  };
  duration: number;  // ms of this batch
  timestamp: number;
}

export interface EmotionAnalysis {
  activation_level: number;      // [0,1]
  emotional_stability: number;   // [0,1]
  recovery_trend: number;        // [-1,1]
  relational_behavior: number;   // [0,1]
  regulation_capacity: number;   // [0,1]
}

interface Env {
  ECOLOGY_KV: KVNamespace;
  AI: Ai; // accepted but unused in Phase 1
}

// ── Validation ───────────────────────────────────────────────────────

function isFinite01(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
}

function validateBatch(body: unknown): { ok: true; batch: GestureFeatureBatch } | { ok: false; error: string } {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Request body must be a JSON object." };
  }

  const b = body as Record<string, unknown>;

  if (typeof b.userId !== "string" || b.userId.length === 0 || b.userId.length > 128) {
    return { ok: false, error: "userId must be a non-empty string (max 128 chars)." };
  }

  if (typeof b.duration !== "number" || !Number.isFinite(b.duration) || b.duration <= 0) {
    return { ok: false, error: "duration must be a positive number (ms)." };
  }

  if (typeof b.timestamp !== "number" || !Number.isFinite(b.timestamp) || b.timestamp <= 0) {
    return { ok: false, error: "timestamp must be a positive epoch-ms number." };
  }

  const f = b.features as Record<string, unknown> | undefined;
  if (!f || typeof f !== "object") {
    return { ok: false, error: "features must be an object." };
  }

  const requiredKeys: (keyof GestureFeatureBatch["features"])[] = [
    "motionEntropy", "rhythmConsistency", "hesitation", "pressure",
    "recoverySpeed", "emotionalDensity", "diffusion", "fragmentation",
  ];

  for (const key of requiredKeys) {
    if (!isFinite01(f[key])) {
      return { ok: false, error: `features.${key} must be a number in [0,1].` };
    }
  }

  return {
    ok: true,
    batch: {
      userId: b.userId as string,
      features: {
        motionEntropy:      f.motionEntropy      as number,
        rhythmConsistency:  f.rhythmConsistency  as number,
        hesitation:         f.hesitation         as number,
        pressure:           f.pressure           as number,
        recoverySpeed:      f.recoverySpeed      as number,
        emotionalDensity:   f.emotionalDensity   as number,
        diffusion:          f.diffusion          as number,
        fragmentation:      f.fragmentation      as number,
      },
      duration: b.duration as number,
      timestamp: b.timestamp as number,
    },
  };
}

// ── Rule Engine ──────────────────────────────────────────────────────

// In-memory ring buffer for recent activation levels (per-user).
// This is ephemeral — lost on worker restart — but that's acceptable
// for Phase 1 since recovery_trend is a "nice to have" signal.
const RECENT_ACTIVATIONS_MAX = 20;
const recentActivations = new Map<string, number[]>();

function pushActivation(userId: string, level: number): number[] {
  let buf = recentActivations.get(userId);
  if (!buf) {
    buf = [];
    recentActivations.set(userId, buf);
  }
  buf.push(level);
  if (buf.length > RECENT_ACTIVATIONS_MAX) {
    buf.shift();
  }
  return buf;
}

/**
 * Compute the slope (linear regression) of the values in `buf`.
 * Returns a value in roughly [-1, 1] after normalising by the value range.
 * Positive slope = improving (activation rising from a low baseline).
 */
function computeSlope(buf: number[]): number {
  if (buf.length < 2) return 0;

  const n = buf.length;
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX  += i;
    sumY  += buf[i];
    sumXY += i * buf[i];
    sumX2 += i * i;
  }

  const denominator = n * sumX2 - sumX * sumX;
  if (denominator === 0) return 0;

  const slope = (n * sumXY - sumX * sumY) / denominator;

  // Normalise: slope is per-sample; with max 20 samples and values in [0,1]
  // the raw slope is in [-1, 1] already for typical data, but clamp to be safe.
  return clamp(slope * (n - 1), -1, 1);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Core rule engine.  Pure function — no side effects, no I/O.
 */
export function runRuleEngine(
  features: GestureFeatureBatch["features"],
  recentActivationBuf: number[],
): EmotionAnalysis {
  const {
    motionEntropy,
    rhythmConsistency,
    hesitation,
    pressure,
    recoverySpeed,
    emotionalDensity,
    diffusion,
    fragmentation,
  } = features;

  // ── activation_level ──────────────────────────────────────────────
  // High when movement is chaotic, emotionally dense, or fragmented.
  const activation_level = clamp(
    motionEntropy      * 0.35 +
    emotionalDensity   * 0.35 +
    fragmentation      * 0.30,
    0, 1,
  );

  // ── emotional_stability ──────────────────────────────────────────
  // Variance of all features — low variance = stable.
  const allValues = [
    motionEntropy, rhythmConsistency, hesitation, pressure,
    recoverySpeed, emotionalDensity, diffusion, fragmentation,
  ];
  const mean = allValues.reduce((a, b) => a + b, 0) / allValues.length;
  const variance = allValues.reduce((a, v) => a + (v - mean) * (v - mean), 0) / allValues.length;
  // Map variance (max possible ~0.25 for uniform [0,1]) to [0,1] stability
  const emotional_stability = clamp(1.0 - variance * 4, 0, 1);

  // ── recovery_trend ───────────────────────────────────────────────
  // Slope of recent activation levels.  Positive = child is calming down
  // (activation decreasing is good, but we invert so positive = improving).
  const slope = computeSlope(recentActivationBuf);
  const recovery_trend = clamp(-slope, -1, 1); // negative slope = calming = positive trend

  // ── relational_behavior ──────────────────────────────────────────
  // Rhythmic, non-hesitant, moderate-pressure gestures near the companion
  // indicate healthy relational engagement.
  const relational_behavior = clamp(
    rhythmConsistency * 0.40 +
    (1 - hesitation)  * 0.30 +
    (1 - diffusion)   * 0.15 +
    pressure          * 0.15,
    0, 1,
  );

  // ── regulation_capacity ──────────────────────────────────────────
  // How quickly the child modulates intensity: fast recovery + low hesitation
  // + ability to sustain rhythm = good self-regulation.
  const regulation_capacity = clamp(
    recoverySpeed       * 0.40 +
    (1 - hesitation)    * 0.25 +
    rhythmConsistency   * 0.20 +
    (1 - fragmentation) * 0.15,
    0, 1,
  );

  return {
    activation_level,
    emotional_stability,
    recovery_trend,
    relational_behavior,
    regulation_capacity,
  };
}

// ── Route ────────────────────────────────────────────────────────────

export function createAnalyzeRoute(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  app.post("/", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body." }, 400);
    }

    const validation = validateBatch(body);
    if (!validation.ok) {
      return c.json({ error: validation.error }, 400);
    }

    const { batch } = validation;
    const { userId, features } = batch;

    // Push current activation into the ring buffer
    // We compute a preliminary activation to feed the buffer
    const preliminaryActivation = clamp(
      features.motionEntropy    * 0.35 +
      features.emotionalDensity * 0.35 +
      features.fragmentation    * 0.30,
      0, 1,
    );
    const recentBuf = pushActivation(userId, preliminaryActivation);

    // Run the rule engine
    const analysis = runRuleEngine(features, recentBuf);

    // Persist ecology state
    let ecology: EcologyState;
    try {
      ecology = await updateEcology(c.env.ECOLOGY_KV, userId, analysis);
    } catch (err) {
      console.error("Failed to update ecology for", userId, err);
      // Non-fatal: return analysis even if KV write fails
      ecology = {
        userId,
        turbidity: 0.3,
        stability: 0.6,
        lightPointDensity: 0.4,
        companionMood: 0.2,
        relationshipDepth: 0.1,
        healingTraces: [],
        lastUpdated: Date.now(),
        totalSessions: 0,
        lastSessionDuration: 0,
      };
    }

    return c.json({
      analysis,
      ecology: {
        turbidity:          ecology.turbidity,
        stability:          ecology.stability,
        lightPointDensity:  ecology.lightPointDensity,
        companionMood:      ecology.companionMood,
        relationshipDepth:  ecology.relationshipDepth,
      },
    });
  });

  return app;
}
