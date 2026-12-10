# What we can claim about the model

Model: yolo11n fine-tuned on RDD2022 (100 epochs), exported as
`model/artifacts/roadwatch_y11n_fp32.onnx` (10.2 MB). All numbers below are
from that ONNX file at the app's 0.40 confidence threshold, on test images the
model never trained on.

## Headline (safe to say)

> When our model flags road damage, it is right 84% of the time, measured on
> 2,471 held-out test images from 6 countries.

US-specific: "flags cracks on US roads with 80% precision" (481 US test images).

## Wording rules

- Say "right 84% of the time when it flags something" (precision), never
  "84% accurate". Recall at 0.40 is about 0.29-0.33: it misses most damage
  in a single frame. The 2-of-3 frame rule and crowd confirmation are what
  cover that.
- Do not quote the 90% US "overall" precision: it averages in a pothole score
  of 1.00 built from about 3 detections (21 US test potholes).
- Say "on road-damage photos", not "while driving". None of these numbers
  come from phone-through-windshield footage yet.
- Keep mAP50 (0.515 random test, 0.53 US) for the technical write-up.
- Unseen-country generalization is weak (Czech mAP50 0.18-0.20). Do not
  claim it works anywhere in the world.

## Sources

| claim | file |
|---|---|
| 84% precision, 6-country test | `rdd_y11n_onnx_fp32/metrics.md` |
| 80% US crack precision | `rdd_y11n_us/metrics.md` |
| PyTorch numbers (0.529 mAP50) | `rdd_y11n/metrics.md` |
