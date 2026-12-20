export const modelEvaluation = {
  confidenceThreshold: 0.4,
  overallPrecision: '~83%',
  heldOutImages: '2,471',
  countryCount: 6,
  overallRecall: '~0.30',
  usCrackPrecision: '~82%',
  usTestImages: 481,
  czechPrecision: '~61%',
  czechRecall: '~0.07',
  sources: [
    'model/reports/rdd_y11s_416_onnx_fp16/metrics.json',
    'model/reports/rdd_y11s_416_us/metrics.json',
  ],
} as const;
