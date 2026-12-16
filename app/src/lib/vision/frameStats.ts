export type Lighting = 'good' | 'dim' | 'dark';

export type FrameStats = {
  /** Mean brightness from 0 to 1. */
  luma: number;
};

/** Mean brightness of an RGBA frame. Returns 0.5 for an empty frame so it never warns. */
export function analyzeFrame(rgba: ArrayLike<number>, width: number, height: number): FrameStats {
  const pixels = width * height;
  if (pixels <= 0 || rgba.length < pixels * 4) return { luma: 0.5 };
  let sum = 0;
  for (let i = 0; i < pixels; i += 1) {
    const o = i * 4;
    sum += 0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2];
  }
  return { luma: sum / pixels / 255 };
}

export function lightingFromLuma(luma: number): Lighting {
  if (luma < 0.12) return 'dark';
  if (luma < 0.25) return 'dim';
  return 'good';
}
