export const modelEvaluation = {
  confidenceThreshold: 0.4,
  overallPrecision: '~80%',
  heldOutImages: '2,471',
  countryCount: 6,
  overallRecall: '~0.36',
  usCrackPrecision: '~82%',
  usTestImages: 481,
  czechPrecision: '~57%',
  czechRecall: '~0.09',
  sources: [
    'model/reports/rdd_y11s_onnx_fp32/metrics.json',
    'model/reports/rdd_y11s_us/metrics.json',
  ],
} as const;
