# Evaluation metrics

Weights: `C:\Users\DagaV\Desktop\Coding Projects\roadwatch\.worktrees\v2\model\artifacts\infralert_grade3_y11s_640_candidate_fp16.onnx`
imgsz: 640
Operating conf: 0.4

## Random test split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.5864 | 0.2843 | 0.8147 | 0.3911 |
| pothole | 0.5226 | 0.2425 | 0.8405 | 0.3123 |
| alligator_crack | 0.6845 | 0.3519 | 0.8068 | 0.5071 |
| line_crack | 0.5521 | 0.2585 | 0.7969 | 0.3537 |

Confidence sweep, precision / recall per class

| conf | pothole | alligator_crack | line_crack |
|---:|---:|---:|---:|
| 0.15 | 0.60 / 0.49 | 0.61 / 0.68 | 0.53 / 0.58 |
| 0.20 | 0.65 / 0.45 | 0.68 / 0.65 | 0.61 / 0.54 |
| 0.25 | 0.70 / 0.42 | 0.73 / 0.62 | 0.68 / 0.49 |
| 0.30 | 0.77 / 0.39 | 0.77 / 0.58 | 0.72 / 0.45 |
| 0.35 | 0.81 / 0.35 | 0.79 / 0.54 | 0.76 / 0.40 |
| 0.40 | 0.84 / 0.31 | 0.81 / 0.51 | 0.80 / 0.35 |
| 0.45 | 0.85 / 0.28 | 0.83 / 0.48 | 0.83 / 0.30 |
| 0.50 | 0.88 / 0.23 | 0.86 / 0.44 | 0.86 / 0.25 |
| 0.55 | 0.91 / 0.18 | 0.89 / 0.40 | 0.90 / 0.20 |
| 0.60 | 0.94 / 0.15 | 0.91 / 0.35 | 0.93 / 0.15 |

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
