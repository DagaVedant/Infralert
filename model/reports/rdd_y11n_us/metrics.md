# Evaluation metrics

Weights: `C:\Users\DagaV\Desktop\Coding Projects\roadwatch\model\artifacts\roadwatch_y11n_fp32.onnx`
imgsz: 640
Operating conf: 0.4

## United States test images only (481 images from the random test split)

| class | mAP50 | mAP50-95 | P@conf | R@conf |
|---|---:|---:|---:|---:|
| overall | 0.5316 | 0.2641 | 0.9002 | 0.2818 |
| pothole | 0.3726 | 0.1818 | 1.0000 | 0.1250 |
| crack | 0.6906 | 0.3465 | 0.8003 | 0.4386 |

Confusion matrix plots: `random_test_confusion_matrix.png`, `random_test_confusion_matrix_normalized.png`

