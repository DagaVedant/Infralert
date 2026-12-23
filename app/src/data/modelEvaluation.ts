export const modelEvaluation = {
  confidenceThreshold: 0.4,
  potholePrecision: '85%',
  heldOutImages: '2,471',
  countryCount: 6,
  potholeRecall: '~0.27',
  usPrecision: '91%',
  usTestImages: 481,
  czechPrecision: '~61%',
  czechRecall: '~0.07',
  sources: [
    'model/reports/rdd_y11s_416_onnx_fp16/metrics.json',
    'model/reports/rdd_y11s_416_us/metrics.json',
  ],
} as const;
