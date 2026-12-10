# Evaluation metrics

Weights: `C:\Users\DagaV\Desktop\Coding Projects\roadwatch\model\runs\rdd_y11n\weights\best.pt`
imgsz: 640
Operating conf: 0.4

## Random test split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.5292 | 0.2625 | 0.8276 | 0.3269 |
| pothole | 0.4675 | 0.2196 | 0.8300 | 0.2590 |
| crack | 0.5909 | 0.3055 | 0.8253 | 0.3948 |

Confusion matrix plots: `random_test_confusion_matrix.png`, `random_test_confusion_matrix_normalized.png`

## Unseen-country Czech split

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.1989 | 0.0686 | 0.5216 | 0.0683 |
| pothole | 0.0982 | 0.0356 | 0.3667 | 0.0203 |
| crack | 0.2997 | 0.1016 | 0.6765 | 0.1163 |

Confusion matrix plots: `czech_test_confusion_matrix.png`, `czech_test_confusion_matrix_normalized.png`
