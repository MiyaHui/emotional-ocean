/**
 * Cloudflare Workers entry point for Emotional Ocean (情绪海).
 *
 * Responsibilities:
 * 1. Serve static assets from the site bucket (Vite build output).
 * 2. Mount the API router.
 * 3. Apply CORS headers for local development.
 * 4. Global error handling.
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import { createAnalyzeRoute } from "./api/analyze";
import { getEcology, saveEcology, DEFAULT_ECOLOGY } from "./storage/ecology";

// ── Environment bindings ─────────────────────────────────────────────

interface Env {
  ECOLOGY_KV: KVNamespace;
  AI: Ai;
  ASSETS: Fetcher; // provided by [site] bucket in wrangler.toml
}

// ── App setup ────────────────────────────────────────────────────────

const app = new Hono<{ Bindings: Env }>();

// CORS — allow the Vite dev server and the production origin
app.use("/api/*", cors({
  origin: [
    "http://localhost:3000",    // Vite dev
    "http://localhost:5173",    // Vite dev alt
    "http://localhost:8788",    // wrangler dev
    "https://emotional-ocean.pages.dev",
  ],
  allowMethods: ["POST", "GET", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization"],
  maxAge: 86400,
}));

// ── API routes ───────────────────────────────────────────────────────

const analyzeRoute = createAnalyzeRoute();
app.route("/api/analyze", analyzeRoute);

// Health check
app.get("/api/health", (c) => {
  return c.json({ status: "ok", timestamp: Date.now() });
});

// GET /api/ecology/:userId — load ecology state
app.get("/api/ecology/:userId", async (c) => {
  const userId = c.req.param("userId");
  if (!userId || userId.length > 128) {
    return c.json({ error: "Invalid userId." }, 400);
  }
  try {
    const state = await getEcology(c.env.ECOLOGY_KV, userId);
    return c.json(state);
  } catch (err) {
    console.error("Failed to read ecology for", userId, err);
    return c.json({ ...DEFAULT_ECOLOGY, userId });
  }
});

// POST /api/ecology/:userId/save — persist ecology state
app.post("/api/ecology/:userId/save", async (c) => {
  const userId = c.req.param("userId");
  if (!userId || userId.length > 128) {
    return c.json({ error: "Invalid userId." }, 400);
  }
  try {
    const body = await c.req.json();
    await saveEcology(c.env.ECOLOGY_KV, userId, { ...body, userId });
    return c.json({ ok: true });
  } catch (err) {
    console.error("Failed to save ecology for", userId, err);
    return c.json({ error: "Failed to save." }, 500);
  }
});

// ── Static asset passthrough ─────────────────────────────────────────
// For any non-API request, forward to the site bucket worker that serves
// the Vite-built client files.  The [site] binding in wrangler.toml
// handles this automatically — we just need to delegate.

app.all("*", async (c) => {
  // The ASSETS binding is a Fetcher provided by the [site] bucket.
  // Forward the original request so it can serve index.html, JS bundles, etc.
  return c.env.ASSETS.fetch(c.req.raw);
});

// ── Error handler ────────────────────────────────────────────────────

app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json(
    { error: "Internal server error. Please try again later." },
    500,
  );
});

// ── Export ────────────────────────────────────────────────────────────

export default app;
