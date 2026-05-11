export type RGB = [number, number, number];

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

export function lerpColor(c1: RGB, c2: RGB, t: number): RGB {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t))
  ];
}

export function rgbToString(color: RGB, alpha: number = 1): string {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

export function blendColors(colors: { color: RGB; weight: number }[]): RGB {
  let totalWeight = 0;
  let r = 0, g = 0, b = 0;

  for (const c of colors) {
    // avoid negative or perfectly zero weights 
    const w = Math.max(0.001, c.weight);
    r += c.color[0] * w;
    g += c.color[1] * w;
    b += c.color[2] * w;
    totalWeight += w;
  }

  return [
    Math.round(r / totalWeight),
    Math.round(g / totalWeight),
    Math.round(b / totalWeight)
  ];
}

export const COLORS = {
  CALM: [100, 220, 255] as RGB,       // Soft ocean blue
  INTENSE: [255, 90, 60] as RGB,      // Energetic coral/orange
  HESITANT: [160, 130, 230] as RGB,   // Muted amethyst
  BACKGROUND: [10, 15, 30] as RGB     // Deep sea dark
};
