"""Check a face and plate detector whole-image and on overlapping tiles.

Reports recall by box size (small, medium, large) and precision per class at one
confidence, on the blur test split. Small faces and plates are the weak spot of
a 416 px model, so tiles are the fix being tested. Optional --photos counts
detections on a folder of street photos so they can be checked by eye.

Usage:
    python blur_eval.py --weights runs/blur/weights/best.pt --out reports/blur_y11n_640
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

MODEL_DIR = Path(__file__).resolve().parents[1]
NAMES = ("face", "plate")
BUCKETS = (("small", 0.0, 0.03), ("medium", 0.03, 0.10), ("large", 0.10, 10.0))


def tile_boxes(w: int, h: int, n: int = 2, overlap: float = 0.2) -> list[tuple[int, int, int, int]]:
    """n by n tiles that overlap by a fraction of a tile, covering the whole image."""
    tw, th = w / (n - (n - 1) * overlap), h / (n - (n - 1) * overlap)
    out = []
    for j in range(n):
        for i in range(n):
            x0 = min(round(i * tw * (1 - overlap)), max(w - round(tw), 0))
            y0 = min(round(j * th * (1 - overlap)), max(h - round(th), 0))
            out.append((x0, y0, min(x0 + round(tw), w), min(y0 + round(th), h)))
    return out


def iou(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """IoU of one box a (x0,y0,x1,y1) against rows of b."""
    ix = np.clip(np.minimum(a[2], b[:, 2]) - np.maximum(a[0], b[:, 0]), 0, None)
    iy = np.clip(np.minimum(a[3], b[:, 3]) - np.maximum(a[1], b[:, 1]), 0, None)
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1]) - inter
    return inter / np.maximum(union, 1e-9)


def nms(dets: np.ndarray, thr: float = 0.5) -> np.ndarray:
    """dets rows are x0,y0,x1,y1,conf,cls. Class-aware non-maximum suppression."""
    keep = []
    for cls in np.unique(dets[:, 5]) if len(dets) else []:
        rows = dets[dets[:, 5] == cls]
        rows = rows[np.argsort(-rows[:, 4])]
        while len(rows):
            keep.append(rows[0])
            rows = rows[1:][iou(rows[0, :4], rows[1:, :4]) < thr] if len(rows) > 1 else rows[1:]
    return np.array(keep) if keep else np.zeros((0, 6))


def bucket(box: np.ndarray, w: int, h: int) -> str:
    size = np.sqrt((box[2] - box[0]) * (box[3] - box[1])) / max(w, h)
    return next(n for n, lo, hi in BUCKETS if lo <= size < hi)


def match(dets: np.ndarray, gts: np.ndarray, thr: float = 0.5):
    """Greedy match. Returns (matched gt indexes, number of false detections)."""
    used, fp = set(), 0
    for d in dets[np.argsort(-dets[:, 4])] if len(dets) else []:
        cand = [k for k in range(len(gts)) if k not in used and gts[k, 4] == d[5]]
        best = max(cand, key=lambda k: iou(d[:4], gts[k : k + 1, :4])[0], default=None)
        if best is not None and iou(d[:4], gts[best : best + 1, :4])[0] >= thr:
            used.add(best)
        else:
            fp += 1
    return used, fp


def score(per_image: list[tuple[np.ndarray, np.ndarray, int, int]]) -> dict:
    """per_image rows are (dets, gts, w, h). Recall by class and size, precision by class."""
    tp = {c: 0 for c in range(2)}
    fp = {c: 0 for c in range(2)}
    hit = {(c, b[0]): [0, 0] for c in range(2) for b in BUCKETS}
    for dets, gts, w, h in per_image:
        used, _ = match(dets, gts)
        for c in range(2):
            d = dets[dets[:, 5] == c] if len(dets) else dets
            u, f = match(d, gts[gts[:, 4] == c] if len(gts) else gts)
            tp[c] += len(u)
            fp[c] += f
        for k, g in enumerate(gts):
            cell = hit[(int(g[4]), bucket(g[:4], w, h))]
            cell[1] += 1
            cell[0] += k in used
    out = {}
    for c, n in enumerate(NAMES):
        out[n] = {
            "precision": tp[c] / max(tp[c] + fp[c], 1),
            "recall": {b[0]: hit[(c, b[0])][0] / max(hit[(c, b[0])][1], 1) for b in BUCKETS},
            "count": {b[0]: hit[(c, b[0])][1] for b in BUCKETS},
        }
    return out


def read_gts(label_file: Path, w: int, h: int) -> np.ndarray:
    rows = []
    if label_file.exists():
        for line in label_file.read_text().splitlines():
            c, cx, cy, bw, bh = line.split()
            cx, cy, bw, bh = float(cx) * w, float(cy) * h, float(bw) * w, float(bh) * h
            rows.append([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2, int(c)])
    return np.array(rows, dtype=float).reshape(-1, 5)


def detect(model, img, imgsz: int, conf: float, tiles: int = 0) -> np.ndarray:
    """Whole-image detections, plus overlapping tiles when tiles > 1, merged by NMS."""
    h, w = img.shape[:2]
    parts = []

    def run(crop, ox, oy):
        r = model.predict(crop, imgsz=imgsz, conf=conf, verbose=False)[0]
        for b, c, k in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.conf.cpu().numpy(), r.boxes.cls.cpu().numpy()):
            parts.append([b[0] + ox, b[1] + oy, b[2] + ox, b[3] + oy, c, k])

    run(img, 0, 0)
    if tiles > 1:
        for x0, y0, x1, y1 in tile_boxes(w, h, tiles):
            run(img[y0:y1, x0:x1], x0, y0)
    return nms(np.array(parts, dtype=float).reshape(-1, 6))


def main() -> None:
    p = argparse.ArgumentParser(description="Evaluate the blur detector whole and tiled")
    p.add_argument("--weights", required=True)
    p.add_argument("--data", default=str(MODEL_DIR / "data" / "blur"))
    p.add_argument("--out", required=True)
    p.add_argument("--conf", type=float, default=0.40)
    p.add_argument("--sizes", default="416,640,960", help="whole-image input sizes to try")
    p.add_argument("--tile-size", type=int, default=640)
    p.add_argument("--photos", default=None, help="folder of street photos, counts only")
    args = p.parse_args()

    import cv2
    from ultralytics import YOLO

    model = YOLO(args.weights)
    modes = [(f"whole_{s}", int(s), 0) for s in args.sizes.split(",")] + [(f"tiled2x2_{args.tile_size}", args.tile_size, 2)]
    root = Path(args.data)
    files = sorted((root / "images" / "test").glob("*.jpg"))
    per_mode: dict[str, list] = {m[0]: [] for m in modes}
    for f in files:
        img = cv2.imread(str(f))
        if img is None:
            continue
        h, w = img.shape[:2]
        gts = read_gts(root / "labels" / "test" / f"{f.stem}.txt", w, h)
        for name, sz, tiles in modes:
            per_mode[name].append((detect(model, img, sz, args.conf, tiles), gts, w, h))
    report = {"weights": args.weights, "conf": args.conf, "test_images": len(files),
              "modes": {name: score(rows) for name, rows in per_mode.items()}}
    if args.photos:
        counts = {}
        for name, sz, tiles in modes:
            tot = [0, 0]
            for f in sorted(Path(args.photos).glob("*.*")):
                img = cv2.imread(str(f))
                if img is not None:
                    d = detect(model, img, sz, args.conf, tiles)
                    tot[0] += int((d[:, 5] == 0).sum()) if len(d) else 0
                    tot[1] += int((d[:, 5] == 1).sum()) if len(d) else 0
            counts[name] = {"faces": tot[0], "plates": tot[1]}
        report["street_photo_counts"] = counts
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "blur_eval.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({m: {c: v["recall"] for c, v in s.items()} for m, s in report["modes"].items()}, indent=1))


if __name__ == "__main__":
    main()
