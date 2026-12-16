export type Lighting = 'good' | 'dim' | 'dark';

export type FrameStats = {
  /** Mean brightness from 0 to 1. */
  luma: number;
  /** Share of the whole frame that is bright and grey or blue, like open sky. */
  skyShare: number;
  /** Share of the lower half that is almost black and flat, like a dashboard. */
  dashShare: number;
};

export type MountProblem = 'sky' | 'dashboard' | null;

/** Mean brightness of an RGBA frame. Returns 0.5 for an empty frame so it never warns. */
export function analyzeFrame(rgba: ArrayLike<number>, width: number, height: number): FrameStats {
  const pixels = width * height;
  if (pixels <= 0 || rgba.length < pixels * 4) return { luma: 0.5, skyShare: 0, dashShare: 0 };
  let sum = 0;
  let sky = 0;
  let dash = 0;
  const half = Math.floor(height / 2) * width;
  for (let i = 0; i < pixels; i += 1) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    sum += y;
    if (y > 0.7 && b >= r - 10) sky += 1;
    if (i >= half && y < 0.08) dash += 1;
  }
  return { luma: sum / pixels, skyShare: sky / pixels, dashShare: dash / Math.max(1, pixels - half) };
}

export function lightingFromLuma(luma: number): Lighting {
  if (luma < 0.12) return 'dark';
  if (luma < 0.25) return 'dim';
  return 'good';
}

/** Rough check. A dark scene at night is not a dashboard, so it only looks when there is light. */
export function mountProblem(stats: FrameStats): MountProblem {
  if (stats.skyShare > 0.6) return 'sky';
  if (stats.luma >= 0.25 && stats.dashShare > 0.7) return 'dashboard';
  return null;
}
