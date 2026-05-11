/**
 * KV storage operations for the Emotional Ecology system.
 *
 * Each user's ecology state is persisted in Cloudflare Workers KV under
 * the key `ecology:<userId>`.  On read we apply time-based decay so the
 * world naturally calms when the child is absent; on write we apply exit
 * smoothing so a turbulent session doesn't leave the world in chaos.
 */

// ── Types ────────────────────────────────────────────────────────────

export interface HealingTrace {
  x: number;
  y: number;
  intensity: number;
  timestamp: number;
}

export interface EcologyState {
  userId: string;
  turbidity: number;            // [0,1]  – murkiness of the water
  stability: number;            // [0,1]  – overall calm
  lightPointDensity: number;    // [0,1]  – sparkle / hope
  companionMood: number;        // [-1,1]  – companion's emotional valence
  relationshipDepth: number;    // [0,1]  – bond with companion
  healingTraces: HealingTrace[];
  lastUpdated: number;          // epoch ms
  totalSessions: number;
  lastSessionDuration: number;  // ms
}

// ── Defaults ─────────────────────────────────────────────────────────

export const DEFAULT_ECOLOGY: EcologyState = {
  userId: "",
  turbidity: 0.3,
  stability: 0.6,
  lightPointDensity: 0.4,
  companionMood: 0.2,
  relationshipDepth: 0.1,
  healingTraces: [],
  lastUpdated: 0,
  totalSessions: 0,
  lastSessionDuration: 0,
};

// ── Helpers ──────────────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Apply time-based decay to an ecology state.
 *
 * When a child is away the world should slowly return to a calm baseline.
 * - turbidity decays exponentially toward 0
 * - stability drifts gently toward 0.5 (neutral)
 * - companionMood drifts toward 0.2 (mildly positive)
 * - lightPointDensity decays slowly toward 0.2
 * - relationshipDepth decays very slowly (bonds persist)
 */
function applyTimeDecay(state: EcologyState, now: number): EcologyState {
  const msSinceUpdate = Math.max(0, now - state.lastUpdated);
  const hoursSinceUpdate = msSinceUpdate / (1000 * 60 * 60);

  if (hoursSinceUpdate < 0.001) return state; // negligible

  return {
    ...state,
    turbidity: state.turbidity * Math.pow(0.95, hoursSinceUpdate),
    stability: state.stability + (0.5 - state.stability) * (1 - Math.pow(0.98, hoursSinceUpdate)),
    lightPointDensity: state.lightPointDensity + (0.2 - state.lightPointDensity) * (1 - Math.pow(0.97, hoursSinceUpdate)),
    companionMood: state.companionMood + (0.2 - state.companionMood) * (1 - Math.pow(0.96, hoursSinceUpdate)),
    relationshipDepth: state.relationshipDepth + (0.05 - state.relationshipDepth) * (1 - Math.pow(0.995, hoursSinceUpdate)),
  };
}

/**
 * Exit smoothing: if the world is turbulent when the session ends,
 * reduce turbidity by 30 % so the child returns to a gentler place.
 */
function applyExitSmoothing(state: EcologyState): EcologyState {
  const TURBULENCE_THRESHOLD = 0.5;
  const SMOOTHING_FACTOR = 0.7; // reduce by 30 %

  if (state.turbidity > TURBULENCE_THRESHOLD) {
    return {
      ...state,
      turbidity: state.turbidity * SMOOTHING_FACTOR,
    };
  }
  return state;
}

/**
 * Sanitise a raw KV value into a valid EcologyState.
 * Handles missing fields, corrupt JSON, and out-of-range values.
 */
function sanitise(raw: unknown, userId: string): EcologyState {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_ECOLOGY, userId };
  }

  const r = raw as Record<string, unknown>;

  return {
    userId,
    turbidity:            clamp(Number(r.turbidity)            ?? DEFAULT_ECOLOGY.turbidity,            0, 1),
    stability:            clamp(Number(r.stability)            ?? DEFAULT_ECOLOGY.stability,            0, 1),
    lightPointDensity:    clamp(Number(r.lightPointDensity)    ?? DEFAULT_ECOLOGY.lightPointDensity,    0, 1),
    companionMood:        clamp(Number(r.companionMood)        ?? DEFAULT_ECOLOGY.companionMood,       -1, 1),
    relationshipDepth:    clamp(Number(r.relationshipDepth)    ?? DEFAULT_ECOLOGY.relationshipDepth,    0, 1),
    healingTraces:        Array.isArray(r.healingTraces)
                            ? (r.healingTraces as HealingTrace[]).slice(-200) // cap at 200 traces
                            : DEFAULT_ECOLOGY.healingTraces,
    lastUpdated:          Number(r.lastUpdated)          || 0,
    totalSessions:        Number(r.totalSessions)        || 0,
    lastSessionDuration:  Number(r.lastSessionDuration)  || 0,
  };
}

// ── Public API ───────────────────────────────────────────────────────

const KEY_PREFIX = "ecology:";

/**
 * Read a user's ecology state from KV, applying time decay.
 * Returns defaults for new / missing / corrupt entries.
 */
export async function getEcology(kv: KVNamespace, userId: string): Promise<EcologyState> {
  const raw = await kv.get(KEY_PREFIX + userId, "json");
  const state = sanitise(raw, userId);
  return applyTimeDecay(state, Date.now());
}

/**
 * Merge an emotion analysis into the ecology state.
 *
 * This is the main "tick" — each analysis batch nudges the world.
 */
export function mergeAnalysisIntoEcology(
  state: EcologyState,
  analysis: {
    activation_level: number;
    emotional_stability: number;
    recovery_trend: number;
    relational_behavior: number;
    regulation_capacity: number;
  },
): EcologyState {
  const {
    activation_level,
    emotional_stability,
    recovery_trend,
    relational_behavior,
    regulation_capacity,
  } = analysis;

  // Turbidity rises with activation, falls with regulation capacity
  const turbidityDelta = activation_level * 0.15 - regulation_capacity * 0.1;
  const newTurbidity = clamp(state.turbidity + turbidityDelta, 0, 1);

  // Stability tracks emotional_stability with momentum
  const newStability = clamp(
    state.stability * 0.7 + emotional_stability * 0.3,
    0, 1,
  );

  // Light points appear when recovery is positive and regulation is working
  const lightDelta = Math.max(0, recovery_trend) * regulation_capacity * 0.08;
  const lightDecay = 0.02;
  const newLightPointDensity = clamp(
    state.lightPointDensity + lightDelta - lightDecay,
    0, 1,
  );

  // Companion mood reflects the child's regulation success
  const companionTarget = regulation_capacity > 0.5 ? 0.4 : -0.1;
  const newCompanionMood = clamp(
    state.companionMood + (companionTarget - state.companionMood) * 0.2,
    -1, 1,
  );

  // Relationship deepens with positive relational behavior
  const relDelta = relational_behavior * 0.03;
  const newRelationshipDepth = clamp(state.relationshipDepth + relDelta, 0, 1);

  return {
    ...state,
    turbidity: newTurbidity,
    stability: newStability,
    lightPointDensity: newLightPointDensity,
    companionMood: newCompanionMood,
    relationshipDepth: newRelationshipDepth,
  };
}

/**
 * Convenience: read, merge analysis, apply exit smoothing, and write back.
 */
export async function updateEcology(
  kv: KVNamespace,
  userId: string,
  analysis: {
    activation_level: number;
    emotional_stability: number;
    recovery_trend: number;
    relational_behavior: number;
    regulation_capacity: number;
  },
): Promise<EcologyState> {
  const state = await getEcology(kv, userId);
  const updated = mergeAnalysisIntoEcology(state, analysis);
  await saveEcology(kv, userId, updated);
  return updated;
}

/**
 * Persist ecology state to KV.
 * Applies exit smoothing before saving and bumps session counters.
 */
export async function saveEcology(
  kv: KVNamespace,
  userId: string,
  state: EcologyState,
): Promise<void> {
  const smoothed = applyExitSmoothing({
    ...state,
    userId,
    lastUpdated: Date.now(),
  });

  // Cap healing traces to avoid unbounded KV growth
  if (smoothed.healingTraces.length > 200) {
    smoothed.healingTraces = smoothed.healingTraces.slice(-200);
  }

  await kv.put(KEY_PREFIX + userId, JSON.stringify(smoothed), {
    expirationTtl: 60 * 60 * 24 * 90, // 90 days
  });
}
