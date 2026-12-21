# Evaluation metrics

Weights: `C:\Users\DagaV\Desktop\Coding Projects\roadwatch\.worktrees\v2\model\artifacts\infralert_grade3_y11s_640_candidate_fp16.onnx`
imgsz: 640
Operating conf: 0.4

## Random test split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.6693 | 0.3796 | 0.8459 | 0.4351 |
| pothole | 0.6223 | 0.3503 | 1.0000 | 0.3478 |
| alligator_crack | 0.6675 | 0.4204 | 0.7586 | 0.4440 |
| line_crack | 0.7180 | 0.3682 | 0.7790 | 0.5136 |

Confidence sweep, precision / recall per class

| conf | pothole | alligator_crack | line_crack |
|---:|---:|---:|---:|
| 0.15 | 0.74 / 0.55 | 0.61 / 0.63 | 0.56 / 0.79 |
| 0.20 | 0.78 / 0.51 | 0.65 / 0.59 | 0.63 / 0.75 |
| 0.25 | 0.85 / 0.38 | 0.70 / 0.58 | 0.69 / 0.69 |
| 0.30 | 0.94 / 0.38 | 0.73 / 0.54 | 0.73 / 0.64 |
| 0.35 | 1.00 / 0.37 | 0.74 / 0.52 | 0.75 / 0.57 |
| 0.40 | 1.00 / 0.35 | 0.76 / 0.44 | 0.78 / 0.51 |
| 0.45 | 1.00 / 0.32 | 0.78 / 0.42 | 0.80 / 0.44 |
| 0.50 | 1.00 / 0.30 | 0.83 / 0.37 | 0.85 / 0.37 |
| 0.55 | 1.00 / 0.27 | 0.86 / 0.33 | 0.88 / 0.30 |
| 0.60 | 1.00 / 0.18 | 0.90 / 0.31 | 0.92 / 0.23 |

Confusion matrix plots: `random_test_confusion_matrix.png`, `random_test_confusion_matrix_normalized.png`

## Unseen-country Czech split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.1763 | 0.0598 | 0.4792 | 0.1136 |
| pothole | 0.0539 | 0.0209 | 0.2860 | 0.0224 |
| alligator_crack | 0.1920 | 0.0603 | 0.3878 | 0.2484 |
| line_crack | 0.2830 | 0.0983 | 0.7638 | 0.0699 |

Confidence sweep, precision / recall per class

| conf | pothole | alligator_crack | line_crack |
|---:|---:|---:|---:|
| 0.15 | 0.18 / 0.05 | 0.25 / 0.39 | 0.60 / 0.18 |
| 0.20 | 0.20 / 0.04 | 0.27 / 0.34 | 0.66 / 0.15 |
| 0.25 | 0.24 / 0.03 | 0.29 / 0.30 | 0.69 / 0.13 |
| 0.30 | 0.30 / 0.03 | 0.32 / 0.28 | 0.73 / 0.10 |
| 0.35 | 0.30 / 0.03 | 0.35 / 0.27 | 0.75 / 0.08 |
| 0.40 | 0.29 / 0.02 | 0.39 / 0.25 | 0.76 / 0.07 |
| 0.45 | 0.30 / 0.02 | 0.40 / 0.21 | 0.83 / 0.06 |
| 0.50 | 0.30 / 0.02 | 0.40 / 0.15 | 0.88 / 0.05 |
| 0.55 | 0.46 / 0.02 | 0.37 / 0.11 | 0.91 / 0.04 |
| 0.60 | 0.61 / 0.01 | 0.46 / 0.09 | 0.97 / 0.02 |

Confusion matrix plots: `czech_test_confusion_matrix.png`, `czech_test_confusion_matrix_normalized.png`
