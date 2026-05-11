import { useEffect, useRef } from 'react';

export default function Starfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = canvas.width;
    let h = canvas.height;

    const stars: any[] = [];
    
    const generateStars = () => {
      stars.length = 0;
      const density = (w * h) / 3000; // density of stars
      for(let i=0; i<density; i++){
        stars.push({
          x: Math.random() * w,
          y: Math.random() * h,
          size: Math.random() * 1.2 + 0.1,
          baseAlpha: Math.random() * 0.5 + 0.1,
          twinkleSpeed: Math.random() * 0.002 + 0.0005,
          twinklePhase: Math.random() * Math.PI * 2
        });
      }
    };

    let animationFrameId: number;

    const resize = () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
      generateStars();
    };
    
    window.addEventListener('resize', resize);
    resize();

    const loop = (time: number) => {
      // Clear with the very deep dark blue
      ctx.fillStyle = '#0A0F1E';
      ctx.fillRect(0, 0, w, h);
      
      // Draw stars
      stars.forEach(star => {
        // Slow twinkling
        const currentAlpha = star.baseAlpha + Math.sin(time * star.twinkleSpeed + star.twinklePhase) * 0.3;
        
        if (currentAlpha > 0) {
          ctx.beginPath();
          // Mostly white, but can add very slight blueish tint due to base colors
          ctx.fillStyle = `rgba(200, 220, 255, ${Math.min(1, currentAlpha)})`;
          ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      animationFrameId = requestAnimationFrame(loop);
    };
    
    animationFrameId = requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />;
}
