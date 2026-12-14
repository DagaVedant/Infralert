export const modelEvaluation = {
  confidenceThreshold: 0.4,
  overallPrecision: '~84%',
  heldOutImages: '2,471',
  countryCount: 6,
  overallRecall: '~0.29',
  usCrackPrecision: '~80%',
  usTestImages: 481,
  czechPrecision: '~51%',
  czechRecall: '~0.06',
  sources: [
    'model/reports/rdd_y11n_onnx_fp32/metrics.json',
    'model/reports/rdd_y11n_us/metrics.json',
  ],
} as const;
