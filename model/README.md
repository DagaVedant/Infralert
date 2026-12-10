# RoadWatch vision model

YOLO11n detector for on-device pothole / crack detection. Trains on RDD2022,
exports ONNX for the PWA (NMS stays in JS).

## Setup

From the repo root, create the venv and install deps (CUDA 12.8 wheels):

```text
cd model
python -m venv .venv
.venv\Scripts\python.exe -m pip install --upgrade pip
.venv\Scripts\pip.exe install torch torchvision --index-url https://download.pytorch.org/whl/cu128
.venv\Scripts\pip.exe install -r requirements.txt
```

Use `model/.venv/Scripts/python.exe` for every command below. Do not install into
global Python.

Raw RDD2022 lives under `model/data/RDD2022/<Country>/train/` (images + Pascal
VOC xmls). Never use the unlabeled `test/` folders.

## Class map and splits

| RDD label | Class |
|---|---|
| D40 | 0 pothole |
| D00, D10, D20 | 1 crack |
| everything else | dropped |

`China_Drone` is excluded (aerial). Czech is held out as `test_czech` (unseen
country). Remaining countries: seed 42, 80/10/10 train/val/test per country.

Converted dataset: `model/data/yolo/` with `rdd.yaml` and `rdd_czech.yaml`
(czech yaml points val/test at `images/test_czech`).

## Prepare data

```text
model/.venv/Scripts/python.exe model/scripts/prepare_rdd.py --clean
```

## Train

Smoke (tiny fraction, few epochs):

```text
model/.venv/Scripts/python.exe model/scripts/train.py --fraction 0.05 --epochs 3 --name smoke
```

Full train (defaults: 100 epochs, name `rdd_y11n`):

```text
model/.venv/Scripts/python.exe model/scripts/train.py
```

Runs land in `model/runs/<name>/`. Best weights:
`model/runs/<name>/weights/best.pt`.

## Evaluate

```text
model/.venv/Scripts/python.exe model/scripts/evaluate.py --weights model/runs/rdd_y11n/weights/best.pt
```

Reports mAP50, mAP50-95, and P/R at conf 0.40 on the random test split and the
Czech held-out split. Writes `metrics.json`, `metrics.md`, and confusion-matrix
plots under `model/reports/<weights-stem>/`.

## Export ONNX

```text
model/.venv/Scripts/python.exe model/scripts/export_onnx.py --weights model/runs/rdd_y11n/weights/best.pt
```

Produces under `model/artifacts/`:

- `roadwatch_y11n_fp32.onnx`
- `roadwatch_y11n_fp16.onnx` (IO kept float32)
- `roadwatch_y11n_int8.onnx` (dynamic QUInt8)
- `export_report.json` (sizes, CPU timings)
- `model_meta.json` (class names, letterbox, thresholds, output layout)

Optional `--val` measures each variant's mAP50 on the random test split and
recommends the smallest file within 2 mAP50 of FP32 (spec 9.1).

App thresholds: detect `conf >= 0.40`, weak `0.25..0.40`, NMS IoU 0.5. Output
layout `[1, 4+nc, N]` (cx, cy, w, h, class scores), no objectness, no NMS in
the graph.
