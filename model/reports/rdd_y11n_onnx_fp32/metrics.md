# Evaluation metrics

Weights: `C:\Users\DagaV\Desktop\Coding Projects\roadwatch\model\artifacts\roadwatch_y11n_fp32.onnx`
imgsz: 640
Operating conf: 0.4

## Random test split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.5147 | 0.2367 | 0.8386 | 0.2851 |
| pothole | 0.4661 | 0.2092 | 0.8470 | 0.2331 |
| crack | 0.5632 | 0.2642 | 0.8303 | 0.3371 |

Confusion matrix plots: `random_test_confusion_matrix.png`, `random_test_confusion_matrix_normalized.png`

## Unseen-country Czech split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.1843 | 0.0665 | 0.5115 | 0.0619 |
| pothole | 0.0865 | 0.0351 | 0.3507 | 0.0152 |
| crack | 0.2822 | 0.0979 | 0.6724 | 0.1085 |

Confusion matrix plots: `czech_test_confusion_matrix.png`, `czech_test_confusion_matrix_normalized.png`
