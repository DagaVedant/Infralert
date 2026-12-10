export type DetectorParams = {
  thresholdG: number;
  minSpeedKmh: number;
  shapeWindowS: number;
};

export const DEFAULT_DETECTOR_PARAMS: DetectorParams = {
  thresholdG: 0.35,
  minSpeedKmh: 8,
  shapeWindowS: 0.5,
};

export type DetectionMarker = {
  index: number;
  t: number;
  shape: 'pothole' | 'bump' | 'spike';
  peakG: number;
};

function classifyShape(
  samples: number[],
  center: number,
  halfWindow: number,
  spikeMaxS: number,
  sampleHz: number,
): 'pothole' | 'bump' | 'spike' {
  const start = Math.max(0, center - halfWindow);
  const end = Math.min(samples.length - 1, center + halfWindow);
  let peak = -Infinity;
  let trough = Infinity;
  let peakI = center;
  let troughI = center;
  let firstAbove = -1;
  let lastAbove = -1;
  const halfThresh = 0.15;

  for (let i = start; i <= end; i++) {
    const v = samples[i] ?? 0;
    if (v > peak) {
      peak = v;
      peakI = i;
    }
    if (v < trough) {
      trough = v;
      troughI = i;
    }
    if (Math.abs(v) > halfThresh) {
      if (firstAbove < 0) firstAbove = i;
      lastAbove = i;
    }
  }

  const durationS =
    firstAbove >= 0 && lastAbove >= firstAbove
      ? (lastAbove - firstAbove + 1) / sampleHz
      : 1 / sampleHz;

  if (durationS < spikeMaxS) return 'spike';
  if (troughI < peakI) return 'pothole';
  return 'bump';
}

/** Simple threshold detector over mock samples for the replay parameter panel. */
export function runThresholdDetection(
  samples: number[],
  speeds: number[],
  sampleHz: number,
  params: DetectorParams,
): DetectionMarker[] {
  const markers: DetectionMarker[] = [];
  const gapSamples = Math.max(1, Math.floor(params.shapeWindowS * sampleHz));
  const halfWindow = Math.max(1, Math.floor(params.shapeWindowS * sampleHz));
  let nextAllowed = 0;

  for (let i = 0; i < samples.length; i++) {
    if (i < nextAllowed) continue;
    const speed = speeds[i] ?? 0;
    if (speed < params.minSpeedKmh) continue;
    const v = samples[i] ?? 0;
    const thresh = params.thresholdG + 0.005 * speed;
    if (Math.abs(v) <= thresh) continue;

    const shape = classifyShape(samples, i, halfWindow, 0.08, sampleHz);
    let peakG = 0;
    for (let j = Math.max(0, i - halfWindow); j <= Math.min(samples.length - 1, i + halfWindow); j++) {
      peakG = Math.max(peakG, Math.abs(samples[j] ?? 0));
    }

    markers.push({
      index: i,
      t: i / sampleHz,
      shape,
      peakG: Number(peakG.toFixed(3)),
    });
    nextAllowed = i + gapSamples;
  }

  return markers;
}
