/**
 * API client for the Emotional Ocean backend.
 *
 * Handles:
 * - Sending gesture feature batches to POST /api/analyze
 * - Loading ecology state from GET /api/ecology/:userId
 * - Saving ecology state on session end
 * - Managing userId (persisted in localStorage)
 */

export interface EmotionAnalysis {
  activation_level: number;
  emotional_stability: number;
  recovery_trend: number;
  relational_behavior: number;
  regulation_capacity: number;
}

export interface EcologyState {
  userId: string;
  turbidity: number;
  stability: number;
  lightPointDensity: number;
  companionMood: number;
  relationshipDepth: number;
  healingTraces: { x: number; y: number; intensity: number; timestamp: number }[];
  lastUpdated: number;
  totalSessions: number;
  lastSessionDuration: number;
}

export interface AnalysisResponse {
  analysis: EmotionAnalysis;
  ecology: {
    turbidity: number;
    stability: number;
    lightPointDensity: number;
    companionMood: number;
    relationshipDepth: number;
  };
}

const API_BASE = '';  // same origin in production, proxied in dev

export class OceanAPI {
  private userId: string;
  private sessionStart: number;

  constructor() {
    this.userId = this.getOrCreateUserId();
    this.sessionStart = Date.now();
  }

  private getOrCreateUserId(): string {
    let id = localStorage.getItem('emotional-ocean-user-id');
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem('emotional-ocean-user-id', id);
    }
    return id;
  }

  getUserId(): string {
    return this.userId;
  }

  /**
   * Send a gesture feature batch to the backend for analysis.
   */
  async analyze(features: { [key: string]: number }, duration: number): Promise<AnalysisResponse | null> {
    try {
      const resp = await fetch(`${API_BASE}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: this.userId,
          features,
          duration,
          timestamp: Date.now(),
        }),
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  }

  /**
   * Load ecology state from the backend.
   */
  async loadEcology(): Promise<EcologyState | null> {
    try {
      const resp = await fetch(`${API_BASE}/api/ecology/${this.userId}`);
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  }

  /**
   * Save ecology state on session end.
   */
  async saveEcology(state: Partial<EcologyState>): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/ecology/${this.userId}/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...state,
          lastSessionDuration: Date.now() - this.sessionStart,
        }),
      });
    } catch {
      // silent fail
    }
  }
}
