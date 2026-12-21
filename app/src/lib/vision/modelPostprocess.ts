export type CameraHazardCategory = 'pothole' | 'crack';

export type CameraDetection = {
  category: CameraHazardCategory;
  confidence: number;
  box: { x: number; y: number; width: number; height: number };
  lane?: 'left' | 'middle' | 'right' | 'unknown';
};

export const MODEL_SIZE = 416;
export const DEFAULT_CONFIDENCE_THRESHOLDS: Record<CameraHazardCategory, number> = {
  // picked from a sweep on US validation photos. Cracks stay higher to limit false alerts
  pothole: 0.3,
  crack: 0.4,
};

type Candidate = CameraDetection & { left: number; top: number; right: number; bottom: number };

function intersectionOverUnion(a: Candidate, b: Candidate): number {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const intersection = width * height;
  const areaA = (a.right - a.left) * (a.bottom - a.top);
  const areaB = (b.right - b.left) * (b.bottom - b.top);
  const union = areaA + areaB - intersection;
  return union > 0 ? intersection / union : 0;
}

export function decodeYoloOutput(
  output: Float32Array,
  sourceWidth: number,
  sourceHeight: number,
  thresholds: Record<CameraHazardCategory, number> = DEFAULT_CONFIDENCE_THRESHOLDS,
  iouThreshold = 0.5,
): CameraDetection[] {
  // one candidate per cell of the stride 8, 16 and 32 grids
  const candidateCount = (MODEL_SIZE / 8) ** 2 + (MODEL_SIZE / 16) ** 2 + (MODEL_SIZE / 32) ** 2;
  const channelCount = 6;
  if (
    !Number.isInteger(sourceWidth) ||
    !Number.isInteger(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    output.length !== channelCount * candidateCount
  ) {
    return [];
  }

  const scale = Math.min(MODEL_SIZE / sourceWidth, MODEL_SIZE / sourceHeight);
  const padX = (MODEL_SIZE - sourceWidth * scale) / 2;
  const padY = (MODEL_SIZE - sourceHeight * scale) / 2;
  const candidates: Candidate[] = [];

  for (let index = 0; index < candidateCount; index++) {
    const centerX = output[index];
    const centerY = output[candidateCount + index];
    const width = output[candidateCount * 2 + index];
    const height = output[candidateCount * 3 + index];
    const potholeScore = output[candidateCount * 4 + index];
    const crackScore = output[candidateCount * 5 + index];
    if (![centerX, centerY, width, height, potholeScore, crackScore].every(Number.isFinite)) {
      continue;
    }

    const category: CameraHazardCategory = potholeScore >= crackScore ? 'pothole' : 'crack';
    const confidence = category === 'pothole' ? potholeScore : crackScore;
    if (confidence < thresholds[category] || width <= 0 || height <= 0) continue;

    const left = Math.max(0, (centerX - width / 2 - padX) / scale);
    const top = Math.max(0, (centerY - height / 2 - padY) / scale);
    const right = Math.min(sourceWidth, (centerX + width / 2 - padX) / scale);
    const bottom = Math.min(sourceHeight, (centerY + height / 2 - padY) / scale);
    if (right <= left || bottom <= top) continue;
    candidates.push({
      category,
      confidence,
      box: { x: left / sourceWidth, y: top / sourceHeight, width: (right - left) / sourceWidth, height: (bottom - top) / sourceHeight },
      left,
      top,
      right,
      bottom,
    });
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  const kept: Candidate[] = [];
  for (const candidate of candidates) {
    if (
      kept.some(
        (other) =>
          other.category === candidate.category &&
          intersectionOverUnion(other, candidate) > iouThreshold,
      )
    ) {
      continue;
    }
    kept.push(candidate);
    if (kept.length === 30) break;
  }

  return kept.map(({ category, confidence, box }) => ({ category, confidence, box }));
}
