# Emotional Ocean (情绪海) — Technical Design Specification

> Revision 2 — incorporating designer and PM review feedback

---

## 1. System Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Browser (Client)                       │
│                                                          │
│  ┌──────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │ WebGL    │  │ Gesture      │  │ Emotion State     │  │
│  │ Renderer │←─│ Engine       │─→│ Manager           │  │
│  └──────────┘  └──────────────┘  └─────────┬─────────┘  │
│       ↑              ↑                      │            │
│       │         ┌────┴─────┐    ┌───────────┴─────────┐  │
│       │         │ Haptic   │    │ Co-regulation       │  │
│       │         │ Feedback │    │ Engine (realtime)    │  │
│       │         └──────────┘    └───────────┬─────────┘  │
│       │                                     │            │
│       │         ┌──────────────┐            │            │
│       └─────────│ Companion    │←───────────┘            │
│                 │ System       │                         │
│                 └──────────────┘                         │
│                                                          │
│  ┌──────────────┐  ┌──────────────┐                     │
│  │ Audio        │  │ Feature      │                     │
│  │ Engine       │  │ Extractor    │──→ /api/analyze     │
│  └──────────────┘  └──────────────┘   (async, batched)  │
└─────────────────────────────────────────────────────────┘
                         │ HTTP
                         ↓
┌─────────────────────────────────────────────────────────┐
│                 Cloudflare Workers                        │
│                                                          │
│  ┌──────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │ Static   │  │ /api/analyze │  │ Workers AI        │  │
│  │ Assets   │  │ (Hono)       │─→│ Inference         │  │
│  └──────────┘  └──────────────┘  └───────────────────┘  │
│                       │                                  │
│                       ↓                                  │
│               ┌──────────────┐                           │
│               │ KV Store     │                           │
│               │ (Ecology)    │                           │
│               └──────────────┘                           │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Technology Stack

| Layer | Technology |
|-------|-----------|
| Rendering | WebGL 2.0 (primary) + WebGL 1.0 fallback |
| Fluid | GPU Stable Fluids + vorticity confinement |
| Particles | WebGL Transform Feedback (2.0) / instanced arrays (1.0) |
| Gestures | Pointer Events API + custom inertia/drag system |
| Haptic | Vibration API (`navigator.vibrate`) |
| Audio | Web Audio API (procedural ambient + reactive sounds) |
| State | Custom reactive state manager |
| Backend | Cloudflare Workers (Hono) |
| AI | Workers AI (async, non-realtime) |
| Storage | Cloudflare KV |
| Build | Vite + TypeScript |
| Deploy | Cloudflare Workers (static + API) |

---

## 3. Core Module Design

### 3.1 Emotion Ocean — 4-Layer Rendering

| Layer | Shader | Description |
|-------|--------|-------------|
| **Deep Ocean** | `deep_ocean.frag` | Ultra-low frequency Perlin noise gradient. Base color shifts with long-term ecology state (turbidity → darker, stability → brighter). |
| **Fluid** | `fluid.frag` | GPU Navier-Stokes solver with vorticity confinement. Velocity field driven by emotional substance injection. Grid resolution: 256×256 (adaptive on low-end). |
| **Residue** | `residue.frag` | Accumulation framebuffer. Emotional substances leave fading traces that persist for minutes. Decay function: `alpha *= 0.997^frame`. |
| **Particle** | `particle.vert/frag` | Ambient particles with breathing motion. React to Companion proximity (attracted/repelled). |

**Vorticity Confinement**: The basic Stable Fluids solver dissipates too quickly. Adding vorticity confinement restores rotational energy, preserving the visual identity of emotional substances (sharp fragments stay sharp, soft flows stay soft).

**WebGL 1.0 Fallback**: On devices that fail WebGL 2.0 detection:
- Fluid: Reduce grid to 128×128, disable vorticity confinement
- Particles: Switch from Transform Feedback to instanced drawing
- Deep Ocean: Simplify noise to 2D simplex
- Residue: Reduce framebuffer resolution by 50%

Detection at startup; fallback is automatic and invisible to the user.

---

### 3.2 Emotional Painting — Substance Generation Pipeline

**Critical design principle**: The system does NOT classify behaviors ("this is a fast swipe") and then map to preset effects. Instead, raw gesture parameters are continuously transformed into emotional substance parameters. The child never feels "the tool responded to my action" — they feel "I injected emotion into the world."

#### Gesture Capture (event-driven, frame-level)

```typescript
interface GestureFrame {
  x: number;              // normalized [0,1]
  y: number;
  pressure: number;       // [0,1] from Pointer Events
  velocity: number;       // px/ms
  acceleration: number;   // px/ms²
  directionChange: number; // radians/frame
  timestamp: number;
}
```

Captured on every `pointermove` event (not on a timer). This ensures frame-level responsiveness.

#### Continuous Parameter Mapping (NOT behavior classification)

Raw gesture data is continuously mapped to emotional substance parameters:

```typescript
interface EmotionalSubstance {
  shapeDynamics: number;    // 0=smooth, 1=fragmented
  energy: number;           // 0=calm, 1=intense
  density: number;          // 0=thin, 1=thick
  diffusion: number;        // 0=contained, 1=spreading
  emotionalTension: number; // 0=relaxed, 1=tense
  rhythm: number;           // 0=irregular, 1=regular
  persistence: number;      // 0=ephemeral, 1=lasting
}
```

**Mapping functions** (continuous, not categorical):

```
shapeDynamics = smoothstep(velocity * directionChange, 0.1, 0.8)
energy = lerp(energy, velocity * pressure, 0.3)  // smoothed
density = pressure
diffusion = 1.0 - pressure  // light touch spreads more
emotionalTension = acceleration_variance * directionChange
rhythm = 1.0 - entropy(recent_timestamps)
persistence = lerp(persistence, energy * density, 0.1)
```

The key: these are **continuous functions**, not if/else branches. A child who swipes "kind of fast" gets a substance that's "kind of fragmented" — not a binary switch between "slow = soft" and "fast = sharp."

#### Visual Substance Rendering

Each emotional substance type has a distinct shader strategy:

| Substance Visual | Shader Approach |
|-----------------|----------------|
| 尖锐碎裂流 (sharp fragments) | High-frequency noise distortion on fluid velocity field + small particle spawn at edges |
| 柔和流带 (soft flow) | Low-frequency smooth velocity injection + gentle color gradient |
| 高密度情绪团 (dense mass) | Metaball density field accumulation + downward gravity bias |
| 浑浊层 (turbid overlay) | Independent opacity buffer with additive blending |

**Recognizable Existence Period**: Emotional substances maintain a visually distinct form for 2-3 seconds before gradually dissolving into the fluid. During this period, the child can see "this is the thing I created." The dissolution is gradual — not a sudden disappearance — so the child can observe their emotion becoming part of the world.

---

### 3.3 Emotional Companion — Life System

**The Companion is the soul of the product.** If the child doesn't perceive it as "alive," the entire product fails.

#### Rendering: Particle Cloud + SDF Boundary

- Semi-fluid boundary defined by Signed Distance Field (SDF)
- Particles scattered near and beyond the boundary
- Internal glow layer (subsurface-like effect)
- **NO FACE**: Particle distribution is continuously randomized via noise-based distortion to prevent pareidolia (the brain seeing faces in random patterns). Test: if a face detection API identifies a face in a Companion screenshot, the noise parameters need adjustment.

#### Multi-Dimensional Continuous Parameter System (NOT a discrete state machine)

The Companion is driven by continuous parameters, not discrete states:

```typescript
interface CompanionState {
  volume: number;        // 0=contracted, 1=expanded
  stability: number;     // 0=vibrating, 1=calm
  luminosity: number;    // 0=dim, 1=glowing
  affinity: number;      // 0=retreating, 1=approaching
  breathingDepth: number; // 0=shallow, 1=deep
  neediness: number;     // 0=self-sufficient, 1=seeking contact
}
```

These parameters are **continuously driven** by world state (activation_level, emotional_stability, etc.) via smooth interpolation — not discrete jumps.

#### Breathing System (organic, not mechanical)

```typescript
interface BreathingConfig {
  inhaleDuration: number;    // shorter (1.0-1.5s)
  exhaleDuration: number;    // longer (1.5-2.5s) — natural 1:1.5 to 1:2 ratio
  amplitudeVariation: number; // ±15% random per cycle
  frequencyVariation: number; // ±10% random per cycle
  emotionalModulation: {
    // High pressure: faster, shallower
    highActivation: { speed: 1.5, depth: 0.5 },
    // Calm: slower, deeper
    lowActivation: { speed: 0.7, depth: 1.0 }
  }
}
```

The breathing is a **perlin-modulated sine wave**, not a pure sine wave. Each cycle has slight random variation in amplitude and timing. The expansion ripples outward from center (not uniform scaling).

#### Unpredictability and "Needs"

To feel alive, the Companion must have behaviors that are NOT direct responses to the child:

- **Idle micro-drift**: When idle, the Companion slowly wanders with noise-driven Brownian motion
- **Occasional curiosity**: Randomly, the Companion briefly orients toward a distant area of emotional substance (not always the child's latest input)
- **Hesitation**: When transitioning between approach and retreat, there's a probabilistic "fidget" — partially committing then pulling back
- **Neediness**: After long periods without child interaction, the Companion slowly drifts toward the last area the child painted. This creates a "it misses you" feeling without any text or speech

#### Behavior Continuum (not state transitions)

Instead of `Idle → Retreat → Approach`, the Companion exists in a continuous parameter space. Example behaviors emerge from parameter combinations:

| World State | volume | stability | luminosity | affinity | Emergent Behavior |
|-------------|--------|-----------|------------|----------|-------------------|
| Turbulent | 0.2 | 0.1 | 0.3 | 0.1 | Contracted, vibrating, dim, retreating |
| Calm | 0.8 | 0.9 | 0.8 | 0.8 | Expanded, calm, glowing, approaching |
| High pressure overlay | 0.3 | 0.2 | 0.1 | 0.2 | Pressed down, sinking, dark |
| Gentle diffusion | 0.7 | 0.7 | 0.9 | 0.7 | Floating, softly glowing, following child |

#### Companion's Back-Influence on World

The Companion is not just a passive receiver — it also affects the world:

- When calm, the Companion emits gentle light particles that slowly clarify the surrounding fluid
- When distressed, the Companion's vibrations create small disturbances in the fluid
- This creates the **bidirectional co-regulation loop**: child → world → Companion → world → child

---

### 3.4 Emotion Dynamics AI — Dual-Layer Architecture

**Realtime layer** (local, frame-level):
- All immediate visual feedback (substance generation, fluid perturbation, Companion reaction)
- Rule engine computing continuous parameters from gesture features
- Zero latency, runs every frame

**Analysis layer** (async, batched):
- Every 2-5 seconds (NOT 500ms), batch gesture features are sent to Workers AI
- Workers AI analyzes longer-term patterns (sustained pressure, recovery tendency, relational behavior)
- Results update: ecology state, Companion personality drift, co-regulation sensitivity
- This layer does NOT affect realtime behavior — only medium/long-term trends

```typescript
interface EmotionAnalysis {
  activation_level: number;      // [0,1] overall arousal
  emotional_stability: number;   // [0,1] consistency
  recovery_trend: number;        // [-1,1] improving vs declining
  relational_behavior: number;   // [0,1] engagement with Companion
  regulation_capacity: number;   // [0,1] ability to modulate
}
```

---

### 3.5 Co-regulation Engine — Time Constants and Rhythm

**The most critical design parameter is timing.** Too fast = conditioned reflex. Too slow = world feels dead.

#### Dual Time Scale Design

| Scale | Duration | Purpose |
|-------|----------|---------|
| **Perceptual** | 0.5-2s | Child sees immediate cause-effect (touch → substance appears) |
| **Co-regulatory** | 10-30s | World gradually shifts to reflect emotional state (not instant) |
| **Ecological** | minutes-hours-days | Long-term residue and recovery |

#### World Baseline (Stable Base)

When the child does nothing, the world has a gentle, predictable baseline:
- Deep Ocean: slow, regular breathing gradient
- Fluid: minimal movement, gentle drift
- Particles: soft random walk
- Companion: slow breathing, occasional idle drift

This baseline is **warm and stable** — the foundation for co-regulation.

#### Response Design (Warm, Not Resistant)

When child expresses high-pressure emotions:
- World does NOT "resist" or "slow down" (which feels like rejection)
- Instead: world becomes slightly more structured — introducing gentle, regular wave patterns
- This is "wrapping turbulence in stability" — the world says "I can hold this"
- Companion: does not flee — stays nearby but compressed, maintaining presence

When child begins to stabilize:
- World responds with warmth: particles synchronize, light points gather
- Companion: gradually unfolds, breathes deepens, drifts closer
- The response has **breathing rhythm** — not a smooth linear improvement, but gentle waves of recovery

#### Gradual Guidance (Lowering the Threshold)

After sustained high-pressure output, the system subtly makes it easier for the child to see positive effects:
- Emotional substances from gentle gestures become slightly more visually prominent
- Companion becomes slightly more responsive to small calming inputs
- This is invisible to the child — it's environmental scaffolding, not a tutorial

---

### 3.6 Emotional Ecology — Persistent State

```typescript
interface EcologyState {
  userId: string;               // anonymous ID (localStorage UUID)

  // World state
  turbidity: number;            // [0,1] overall murkiness
  stability: number;            // [0,1] world stability baseline
  lightPointDensity: number;    // [0,1] ambient light particles

  // Companion memory
  companionMood: number;        // [-1,1] baseline disposition
  relationshipDepth: number;    // [0,1] accumulated positive interactions

  // Healing memory
  healingTraces: HealingTrace[]; // areas previously healed by child

  // Temporal
  lastUpdated: number;          // timestamp
  totalSessions: number;        // session count
  lastSessionDuration: number;  // ms
}
```

**Decay Function**: Emotional residues don't disappear suddenly. They decay exponentially:
```
turbidity *= Math.pow(0.95, hoursSinceLastVisit)
stability += (0.5 - stability) * 0.1  // regresses toward neutral
```

**Healing Traces**: When a child stabilizes the world, that area retains a faint glow — even if the world later becomes turbulent again. "Even if you stumble, your previous progress isn't erased."

**Return Experience**: When a child returns after absence:
- The world gently fades in from darkness (2-3 seconds)
- Companion slowly drifts into view, as if "noticing the child has returned"
- If the world was left in a good state, Companion is slightly brighter
- If the world was left turbulent, Companion is subdued but present — no judgment

**Exit Safety**: When the child leaves (visibility change / beforeunload):
- Current state is saved to KV
- If the world is highly turbulent, it's gently smoothed before saving (decay by 30%)
- "The world heals a little while you're away" — the child never returns to a "damaged" world

---

### 3.7 Audio Engine — Procedural Ambient Sound

Audio is essential for embodied cognition. Phase 1 includes:

| Sound | Trigger | Implementation |
|-------|---------|---------------|
| **Ocean ambience** | Always playing | Layered noise (brown + pink), volume tied to fluid activity |
| **Substance injection** | Touch begins | Short filtered burst, pitch/texture varies with emotional substance type |
| **Companion breathing** | Always | Procedural breath sound, rhythm synced to breathing parameters |
| **World response** | Co-regulation shifts | Gentle tonal shift in ambient, volume and harmonic content change |

All sounds are procedurally generated via Web Audio API — no audio file loading, no loading delays.

**Volume safety**: All audio is limited to child-safe levels (max 60dB equivalent). A subtle volume control is accessible by long-pressing a corner of the screen (the only hidden UI element).

---

### 3.8 Haptic Feedback

On devices with vibration support:

| Event | Vibration Pattern |
|-------|------------------|
| Touch contact | Single short pulse (10ms) |
| Fast swipe | Rapid alternating pattern (5ms on, 5ms off) |
| Slow slide | Gentle continuous (50ms, low intensity) |
| Long press onset | Deep sustained (200ms) |
| Companion nearby | Soft rhythmic pulse synced to breathing |

Haptic is supplementary — the experience must work without it. On devices without vibration, it's silently skipped.

---

### 3.9 First Touch Guidance (Zero-UI Onboarding)

Without any text, buttons, or instructions:

1. **World loads breathing** — Deep Ocean gently pulses, particles drift
2. **Companion floats near center** — clearly the most "alive" thing on screen
3. **Subtle water ripple** appears at a random point — a gentle invitation
4. **Companion drifts slightly toward the ripple** — showing "something interesting is there"
5. **Child touches** — the ripple responds dramatically (first-touch amplification)
6. **Substance appears** — brighter, more prominent than subsequent ones
7. **Companion reacts visibly** — larger movement than usual, "noticing" the child

The first touch has **amplified feedback** so the child immediately understands "I can affect this world."

---

## 4. First Screen Flow (Matching Product Doc)

| Stage | Trigger | Technical Implementation |
|-------|---------|------------------------|
| 1. World breathes, Companion floats | Page load | Deep Ocean shader active, Companion idle breathing + micro-drift |
| 2. Child's first touch | Pointer down | First-touch amplification: substance 2x brighter, Companion reacts 2x stronger |
| 3. Substance diffuses into ocean | Pointer move + time | Substance maintains recognizable form 2-3s, then gradually dissolves into fluid |
| 4. Companion affected | Substance reaches Companion zone | Companion parameters shift continuously (volume↓, stability↓, affinity varies) |
| 5. Child observes | Pointer up | World continues subtle changes — substance trails fade, Companion slowly adjusts, particles react |
| 6. Child tries to adjust | Second touch | World state is different now — same gesture produces different effect (the world remembers) |
| 7. World and Companion stabilize | Gentle sustained input | Turbidity decreases, Companion breathing deepens, light points gather, particles synchronize |

---

## 5. UI Principles (Strict Compliance)

- **Zero UI**: No toolbar, brush icons, emotion labels, function pages, "start" button
- **The world IS the interface**: All interaction through touching the world
- **Touching liquid**: Inertia, drag, surface tension animation (凹陷→破裂→注入)
- **Feedback from world changes only**: No numbers, text, or prompts
- **No text rendering pipeline exists in the Companion system** — architectural guarantee that Companion can never "speak"

---

## 6. Emotional Substance Visual Specifications

| Behavior Pattern | Substance Visual | Color Palette | Shader Notes |
|-----------------|-----------------|---------------|-------------|
| High-frequency chaotic | Sharp fragments, crackling edges, high-freq vibration | Warm reds/oranges, high saturation | High noise frequency, fast velocity field distortion |
| Slow sliding | Soft flow ribbon, smooth diffusion, breathing feel | Cool blues/greens, low saturation | Low noise frequency, gentle velocity injection |
| Long press | Dense mass, sinking structure, pressure zone | Deep purples, high density | Metaball accumulation, gravity bias, opacity buildup |
| Repeated overlay | Turbid layer, emotion pile-up, opaque region | Muddy browns/grays | Additive opacity buffer, reduced transparency |

---

## 7. File Structure

```
情绪海/
├── src/
│   ├── main.ts
│   ├── renderer/
│   │   ├── WebGLRenderer.ts
│   │   ├── shaders/
│   │   │   ├── deep_ocean.frag
│   │   │   ├── fluid.frag
│   │   │   ├── fluid_advection.frag
│   │   │   ├── fluid_divergence.frag
│   │   │   ├── fluid_pressure.frag
│   │   │   ├── fluid_vorticity.frag
│   │   │   ├── residue.frag
│   │   │   ├── particle.vert
│   │   │   ├── particle.frag
│   │   │   ├── companion_sdf.frag
│   │   │   └── substance.frag
│   │   └── layers/
│   │       ├── DeepOceanLayer.ts
│   │       ├── FluidLayer.ts
│   │       ├── ResidueLayer.ts
│   │       └── ParticleLayer.ts
│   ├── painting/
│   │   ├── GestureEngine.ts
│   │   ├── SubstanceMapper.ts
│   │   └── SubstanceRenderer.ts
│   ├── companion/
│   │   ├── CompanionSystem.ts
│   │   ├── CompanionRenderer.ts
│   │   ├── BreathingSystem.ts
│   │   └── BehaviorDrive.ts
│   ├── ai/
│   │   ├── FeatureExtractor.ts
│   │   ├── RealtimeRuleEngine.ts
│   │   └── EmotionAPI.ts
│   ├── world/
│   │   ├── CoRegulationEngine.ts
│   │   ├── EmotionalEcology.ts
│   │   └── TimeConstants.ts
│   ├── audio/
│   │   └── AudioEngine.ts
│   ├── haptic/
│   │   └── HapticEngine.ts
│   └── state/
│       └── EmotionStateManager.ts
├── workers/
│   ├── index.ts
│   ├── api/
│   │   └── analyze.ts
│   └── storage/
│       └── ecology.ts
├── public/
│   └── index.html
├── vite.config.ts
├── wrangler.toml
├── tsconfig.json
└── package.json
```

---

## 8. Key Time Constants

| Parameter | Value | Rationale |
|-----------|-------|-----------|
| Gesture capture rate | Every pointer event (~60-120Hz) | Frame-level responsiveness |
| Substance recognizable period | 2-3 seconds | Child can observe "I made this" |
| Substance full dissolution | 8-15 seconds | Gradual, not sudden |
| Companion reaction delay | 0.5-1.5 seconds | "Perception → response" feels organic |
| Co-regulation shift | 10-30 seconds | Not instant, not dead |
| AI batch analysis interval | 2-5 seconds | Medium-term pattern detection |
| Breathing cycle | 2.5-4 seconds | Natural respiratory rate |
| Ecology decay | hours-days | Time heals |
| First-touch amplification duration | First 10 seconds | Establishes cause-effect understanding |

---

## 9. Risk Mitigations

| Risk | Mitigation |
|------|-----------|
| Companion not perceived as life | Continuous parameters + unpredictability + neediness + breathing variation |
| Pareidolia (seeing faces) | Continuous noise-based particle distortion + face detection testing |
| Causal chain breaks | First-touch amplification + visual flow guides + substance existence period |
| Low-end device performance | WebGL 1.0 fallback + adaptive resolution + reduced particle count |
| Co-regulation feels like resistance | Warm response design + "wrapping in stability" not "slowing down" |
| Child returns to damaged world | Exit smoothing + natural decay + "world heals while you're away" |
| Audio annoying/disturbing | Procedural + volume-limited + corner long-press to mute |
