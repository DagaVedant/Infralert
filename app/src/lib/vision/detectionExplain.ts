import { DEFAULT_CONFIDENCE_THRESHOLDS, type CameraHazardCategory } from './modelPostprocess';

export type DetectionVerdict = {
  category: CameraHazardCategory;
  confidence: number;
  threshold: number;
  counted: boolean;
};

/**
 * Compares a stored camera detection with the class threshold the detector used.
 * Returns null unless both the class and a finite confidence were kept, so the
 * screen never shows a confidence that was not measured.
 */
export function explainDetection(
  modelClass: string | null,
  modelConf: number | null,
  thresholds: Record<CameraHazardCategory, number> = DEFAULT_CONFIDENCE_THRESHOLDS,
): DetectionVerdict | null {
  if (modelClass !== 'pothole' && modelClass !== 'crack') return null;
  if (modelConf === null || !Number.isFinite(modelConf)) return null;
  const threshold = thresholds[modelClass];
  return { category: modelClass, confidence: modelConf, threshold, counted: modelConf >= threshold };
}
