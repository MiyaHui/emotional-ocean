import { useEffect, useRef } from 'react';
import { CoRegulationState, DEFAULT_COREGULATION, EngineContext, Lifeform, Particle, PointerTracker } from '../lib/engine';
import { COLORS, rgbToString } from '../lib/color';
import { AmbientAudio } from '../lib/audio';
import { FeatureExtractor } from '../lib/features';
import { OceanAPI } from '../lib/api';

export default function EmotionSeaCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef({
    tracker: new PointerTracker(),
    lifeform: new Lifeform(),
    particles: [] as Particle[],
    audio: new AmbientAudio(),
    audioStarted: false,
    featureExtractor: new FeatureExtractor(),
    api: new OceanAPI(),
    coReg: { ...DEFAULT_COREGULATION } as CoRegulationState,
    lastAnalyzeTime: 0,
    analyzeInterval: 3000, // 3 seconds
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animationFrameId: number;
    let lastTime = performance.now() / 1000;

    // Handle Resize
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', resize);
    resize();

    // Interaction Handlers
    const engine = engineRef.current;
    const { tracker, featureExtractor, api } = engine;

    // Load ecology state on session start
    api.loadEcology().then((eco) => {
      if (eco) {
        engine.coReg = {
          ...engine.coReg,
          turbidity: eco.turbidity,
          stability: eco.stability,
          lightPointDensity: eco.lightPointDensity,
          companionMood: eco.companionMood,
          relationshipDepth: eco.relationshipDepth,
        };
      }
    });

    const handlePointerDown = (e: PointerEvent) => {
      tracker.isDown = true;
      tracker.x = e.clientX;
      tracker.y = e.clientY;
      tracker.lastX = e.clientX;
      tracker.lastY = e.clientY;

      // Feed feature extractor
      featureExtractor.addPoint(e.clientX, e.clientY, performance.now());

      // Initialize audio on first touch (browser autoplay policy)
      if (!engine.audioStarted) {
        engine.audio.init();
        engine.audio.resume();
        engine.audio.start();
        engine.audioStarted = true;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      tracker.x = e.clientX;
      tracker.y = e.clientY;
      // Feed feature extractor while pointer is down
      if (tracker.isDown) {
        featureExtractor.addPoint(e.clientX, e.clientY, performance.now());
      }
    };

    const handlePointerUp = () => {
      tracker.isDown = false;
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    // Save ecology on page unload
    const handleUnload = () => {
      api.saveEcology(engine.coReg);
    };
    window.addEventListener('beforeunload', handleUnload);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleUnload();
    });

    // Main Loop
    const loop = (timestamp: number) => {
      const time = timestamp / 1000;
      let deltaTime = Math.min(time - lastTime, 0.1);
      lastTime = time;

      const engineCtx: EngineContext = {
        ctx,
        width: canvas.width,
        height: canvas.height,
        time,
        deltaTime,
      };

      // 1. Update Core
      tracker.update(engineCtx);
      engine.lifeform.update(engineCtx, tracker, engine.coReg);

      // 2. Periodic AI analysis
      if (tracker.isDown && time * 1000 - engine.lastAnalyzeTime > engine.analyzeInterval) {
        engine.lastAnalyzeTime = time * 1000;
        const features = featureExtractor.extract();
        const duration = featureExtractor.getBatchDuration();

        api.analyze(features as unknown as Record<string, number>, duration).then((resp) => {
          if (resp) {
            // Update co-regulation state from AI response
            engine.coReg = {
              ...engine.coReg,
              ...resp.analysis,
              turbidity: resp.ecology.turbidity,
              stability: resp.ecology.stability,
              lightPointDensity: resp.ecology.lightPointDensity,
              companionMood: resp.ecology.companionMood,
              relationshipDepth: resp.ecology.relationshipDepth,
            };
          }
        });
      }

      // 3. Clear Screen with trailing effect
      // Turbid world = faster fade (more residue), clear world = longer trails
      const fadeAlpha = 0.1 + engine.coReg.turbidity * 0.1;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeAlpha})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.globalCompositeOperation = 'lighter';

      // 4. Spawn emotional matter (particles) based on interactions
      if (tracker.isDown) {
        let spawnCount = 0;
        if (tracker.intensity > 0.5) spawnCount = 3 + Math.floor(Math.random() * 5);
        else if (tracker.calmness > 0.5) spawnCount = Math.random() > 0.5 ? 1 : 0;
        else if (tracker.hesitation > 0.5) spawnCount = Math.random() > 0.7 ? 2 : 0;

        // Co-regulation: high regulation capacity = calmer particle spawning
        if (engine.coReg.regulation_capacity > 0.7) {
          spawnCount = Math.min(spawnCount, 2);
        }

        for (let i = 0; i < spawnCount; i++) {
          let vx = 0, vy = 0;
          let isRoots = false;
          let size = 5;
          let lifeOffset = 0;

          if (tracker.intensity > 0.5) {
            vx = (Math.random() - 0.5) * 600 * tracker.intensity;
            vy = (Math.random() - 0.5) * 600 * tracker.intensity;
            size = 3 + Math.random() * 5;
          } else if (tracker.hesitation > 0.5) {
            vx = (Math.random() - 0.5) * 15;
            vy = (Math.random() - 0.5) * 15;
            isRoots = true;
            size = 2 + Math.random() * 4;
            lifeOffset = 0.4;
          } else {
            vx = (Math.random() - 0.5) * 80;
            vy = (Math.random() - 0.5) * 80;
            size = 6 + Math.random() * 8;
          }

          const color = engine.lifeform.currentColor;

          const p = new Particle(tracker.x, tracker.y, vx, vy, color, size, isRoots);
          p.life -= lifeOffset;
          engine.particles.push(p);

          engine.audio.playTouchTone(tracker.intensity);
        }
      }

      // 5. Update and Draw Particles
      for (let i = engine.particles.length - 1; i >= 0; i--) {
        const p = engine.particles[i];
        p.update(engineCtx, engine.lifeform.x, engine.lifeform.y);
        p.draw(engineCtx);
        if (p.life <= 0) {
          engine.particles.splice(i, 1);
        }
      }

      // 6. Draw Lifeform
      engine.lifeform.draw(engineCtx, tracker);

      // 7. Update audio — blend local tracker with co-regulation state
      const audioIntensity = tracker.intensity * 0.6 + engine.coReg.activation_level * 0.4;
      const audioCalmness = tracker.calmness * 0.5 + engine.coReg.stability * 0.3
        + engine.coReg.lightPointDensity * 0.2;
      engine.audio.update(audioIntensity, audioCalmness);

      animationFrameId = requestAnimationFrame(loop);
    };

    animationFrameId = requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('beforeunload', handleUnload);
      cancelAnimationFrame(animationFrameId);
      engine.audio.destroy();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 block w-full h-full touchscreen-none bg-transparent cursor-crosshair z-10"
      style={{ touchAction: 'none' }}
    />
  );
}
