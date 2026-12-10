export const modelEvaluation = {
  confidenceThreshold: 0.4,
  overallPrecision: '~84%',
  heldOutImages: '2,471',
  countryCount: 6,
  overallRecall: '~0.29',
  usCrackPrecision: '~80%',
  usTestImages: 481,
  sources: [
    'model/reports/CLAIMS.md',
    'model/reports/rdd_y11n_onnx_fp32/metrics.md',
    'model/reports/rdd_y11n_us/metrics.md',
  ],
} as const;
