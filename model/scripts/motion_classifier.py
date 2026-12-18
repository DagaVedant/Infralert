"""Classify motion windows as pothole, speed bump, rail crossing or none.

Compares a nearest-centroid classifier on window features against a Python port
of the rule-based shape logic in packages/core/detector.ts (ImuDetector.finish:
speed gate, threshold, spike cut-off, then pothole if the trough comes before the
peak, else bump). The rule detector has no rail-crossing class, so it can only
miss rail windows.

Training data source (printed on every run):
  default  synthetic windows generated here (labeled "synthetic"). The repo has no
           recorded, labeled motion data, so these are not real drives.
  --data   a JSONL file, one window per line:
           {"label": "pothole", "dev": [g values...], "speed_kmh": 30, "hz": 60}
           label is one of pothole, speed_bump, rail_crossing, none.

Usage:
    python motion_classifier.py --dry-run
    python motion_classifier.py --per-label 300 --seed 1 --out motion_report.json
    python motion_classifier.py --data windows.jsonl --out motion_report.json

Standard library only. No training on GPU, nothing downloaded.
"""

from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path
from typing import Optional

LABELS = ("pothole", "speed_bump", "rail_crossing", "none")
HZ = 60
WINDOW_S = 1.5
NOISE_G = 0.03
TRAIN_FRACTION = 0.7
SPEED_GATE_KMH = 8.0  # ImuDetector minSpeedKmh
SPIKE_MAX_S = 0.08  # ImuDetector spikeMaxS
FEATURE_HALF_S = 0.5  # ImuDetector featurePreS / featurePostS
EVENT_G = 0.25
MIN_EVENT_GAP_S = 0.1


def threshold(speed_kmh: float) -> float:
    """ImuDetector thresholdFor: baseThresholdG 0.35 plus 0.005 per km/h."""
    return 0.35 + 0.005 * speed_kmh


def rule_label(dev: list[float], speed_kmh: float, hz: int = HZ) -> str:
    """Window-level port of the ImuDetector trigger and shape rules."""
    if speed_kmh < SPEED_GATE_KMH:
        return "none"
    thr = threshold(speed_kmh)
    trig = next((i for i, v in enumerate(dev) if abs(v) > thr), None)
    if trig is None:
        return "none"
    half_n = int(FEATURE_HALF_S * hz)
    lo, hi = max(0, trig - half_n), min(len(dev), trig + half_n + 1)
    feature = dev[lo:hi]
    above = [i for i, v in enumerate(feature) if abs(v) > thr / 2]
    period = 1.0 / hz
    duration = (above[-1] - above[0]) * period + period if above else period
    if duration < SPIKE_MAX_S:
        return "none"
    peak = max(range(len(feature)), key=lambda i: feature[i])
    trough = min(range(len(feature)), key=lambda i: feature[i])
    return "pothole" if trough < peak else "speed_bump"


def _bump(dev: list[float], hz: int, center_s: float, amp: float, width_s: float) -> None:
    for i in range(len(dev)):
        t = i / hz
        dev[i] += amp * math.exp(-0.5 * ((t - center_s) / width_s) ** 2)


def make_window(label: str, rng: random.Random, hz: int = HZ) -> dict:
    """One simulated window per label. The shapes are a model, not measurements."""
    n = int(WINDOW_S * hz)
    dev = [0.0] * n
    t0 = WINDOW_S / 2 + rng.uniform(-0.1, 0.1)
    if label == "pothole":
        amp = rng.uniform(0.6, 1.5)
        width = rng.uniform(0.04, 0.07)
        _bump(dev, hz, t0 - 0.1, -amp, width)
        _bump(dev, hz, t0 + 0.1, amp * 0.6, width)
    elif label == "speed_bump":
        amp = rng.uniform(0.5, 0.9)
        _bump(dev, hz, t0, amp, rng.uniform(0.12, 0.18))
        _bump(dev, hz, t0 + 0.25, -amp * 0.3, 0.12)
    elif label == "rail_crossing":
        k = rng.randint(3, 5)
        spacing = rng.uniform(0.14, 0.2)
        start = t0 - (k - 1) * spacing / 2
        for j in range(k):
            sign = 1.0 if j % 2 == 0 else -1.0
            _bump(dev, hz, start + j * spacing, sign * rng.uniform(0.4, 0.7), 0.03)
    else:
        if rng.random() < 0.5:
            _bump(dev, hz, t0, rng.uniform(0.1, 0.3), 0.05)
    dev = [v + rng.gauss(0.0, NOISE_G) for v in dev]
    return {"label": label, "dev": dev, "speed_kmh": rng.uniform(5.0, 60.0), "hz": hz}


def simulate(per_label: int, seed: int) -> list[dict]:
    rng = random.Random(seed)
    return [make_window(lbl, rng) for lbl in LABELS for _ in range(per_label)]


def load_jsonl(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        obj = json.loads(line)
        if obj["label"] not in LABELS:
            raise ValueError(f"unknown label {obj['label']!r} in {path}")
        rows.append(
            {
                "label": obj["label"],
                "dev": [float(v) for v in obj["dev"]],
                "speed_kmh": float(obj.get("speed_kmh", 30.0)),
                "hz": int(obj.get("hz", HZ)),
            }
        )
    return rows


def features(row: dict) -> list[float]:
    dev, hz = row["dev"], row["hz"]
    thr = EVENT_G
    peak = max(range(len(dev)), key=lambda i: dev[i])
    trough = min(range(len(dev)), key=lambda i: dev[i])
    events = 0
    last = None
    gap = MIN_EVENT_GAP_S * hz
    for i in range(1, len(dev) - 1):
        a = abs(dev[i])
        if a > thr and a >= abs(dev[i - 1]) and a > abs(dev[i + 1]) and (last is None or i - last >= gap):
            events += 1
            last = i
    above = sum(1 for v in dev if abs(v) > thr / 2)
    return [
        max(dev) - min(dev),
        1.0 if trough < peak else 0.0,
        float(events),
        above / hz,
        row["speed_kmh"] / 100.0,
        max(abs(v) for v in dev),
    ]


def fit_centroids(X: list[list[float]], y: list[str]) -> tuple[dict, list[float], list[float]]:
    cols = list(zip(*X))
    means = [sum(c) / len(c) for c in cols]
    stds = [math.sqrt(sum((v - m) ** 2 for v in c) / len(c)) or 1.0 for c, m in zip(cols, means)]
    sums: dict[str, list[float]] = {}
    counts: dict[str, int] = {}
    for x, lbl in zip(X, y):
        z = [(v - m) / s for v, m, s in zip(x, means, stds)]
        acc = sums.setdefault(lbl, [0.0] * len(z))
        for j, v in enumerate(z):
            acc[j] += v
        counts[lbl] = counts.get(lbl, 0) + 1
    centroids = {lbl: [v / counts[lbl] for v in acc] for lbl, acc in sums.items()}
    return centroids, means, stds


def predict_centroid(x: list[float], centroids: dict, means: list[float], stds: list[float]) -> str:
    z = [(v - m) / s for v, m, s in zip(x, means, stds)]
    return min(centroids, key=lambda lbl: sum((a - b) ** 2 for a, b in zip(z, centroids[lbl])))


def score(y_true: list[str], y_pred: list[str]) -> dict:
    per = {}
    for lbl in LABELS:
        tp = sum(1 for t, p in zip(y_true, y_pred) if t == lbl and p == lbl)
        n_true = sum(1 for t in y_true if t == lbl)
        n_pred = sum(1 for p in y_pred if p == lbl)
        per[lbl] = {
            "n": n_true,
            "recall": tp / n_true if n_true else float("nan"),
            "precision": tp / n_pred if n_pred else float("nan"),
        }
    acc = sum(1 for t, p in zip(y_true, y_pred) if t == p) / len(y_true)
    return {"accuracy": acc, "per_label": per}


def run(rows: list[dict]) -> dict:
    rows = list(rows)
    random.Random(0).shuffle(rows)
    cut = int(TRAIN_FRACTION * len(rows))
    train, test = rows[:cut], rows[cut:]
    X_train = [features(r) for r in train]
    centroids, means, stds = fit_centroids(X_train, [r["label"] for r in train])
    y_true = [r["label"] for r in test]
    y_clf = [predict_centroid(features(r), centroids, means, stds) for r in test]
    y_rule = [
        {"pothole": "pothole", "speed_bump": "speed_bump"}.get(rule_label(r["dev"], r["speed_kmh"], r["hz"]), "none")
        for r in test
    ]
    return {
        "n_train": len(train),
        "n_test": len(test),
        "classifier": score(y_true, y_clf),
        "rule_detector": score(y_true, y_rule),
    }


def describe_source(data: Optional[Path], per_label: int, seed: int) -> str:
    if data is None:
        return (
            f"synthetic windows generated by motion_classifier.py "
            f"({per_label} per label, seed {seed}); not recorded drives"
        )
    return f"recorded JSONL file {data}"


def print_report(source: str, rep: dict) -> None:
    print(f"training data source: {source}")
    print(f"split: {rep['n_train']} train / {rep['n_test']} test windows")
    print(f"{'label':<14} {'n':>5} {'clf recall':>11} {'clf prec':>9} {'rule recall':>12} {'rule prec':>10}")
    clf, rule = rep["classifier"], rep["rule_detector"]
    for lbl in LABELS:
        c, r = clf["per_label"][lbl], rule["per_label"][lbl]
        print(
            f"{lbl:<14} {c['n']:>5} {c['recall']:>11.3f} {c['precision']:>9.3f} "
            f"{r['recall']:>12.3f} {r['precision']:>10.3f}"
        )
    print(f"accuracy: classifier {clf['accuracy']:.3f}   rule detector {rule['accuracy']:.3f}")
    print("rule detector has no rail_crossing class, so its rail recall is 0 by design")


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Classify motion windows; compare with the rule detector")
    p.add_argument("--data", type=Path, default=None, help="JSONL of labeled windows (default: synthetic)")
    p.add_argument("--per-label", type=int, default=300, help="synthetic windows per label")
    p.add_argument("--seed", type=int, default=1, help="synthetic seed")
    p.add_argument("--out", type=Path, default=None, help="write the JSON report here")
    p.add_argument("--dry-run", action="store_true", help="print the plan, read and fit nothing")
    return p.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> Optional[dict]:
    args = parse_args(argv)
    source = describe_source(args.data, args.per_label, args.seed)
    if args.dry_run:
        print("dry run: nothing read, fitted or written")
        print(f"training data source: {source}")
        if args.data is not None:
            state = "found" if args.data.is_file() else "MISSING"
            print(f"data file: {args.data} ({state})")
        print(f"labels: {', '.join(LABELS)}")
        print("classifier: nearest centroid on 6 window features, standardized")
        print("baseline: rule detector ported from packages/core/detector.ts")
        if args.out:
            print(f"would write JSON report to {args.out}")
        return None

    rows = load_jsonl(args.data) if args.data is not None else simulate(args.per_label, args.seed)
    rep = run(rows)
    rep["data_source"] = source
    print_report(source, rep)
    if args.out:
        args.out.write_text(json.dumps(rep, indent=2) + "\n", encoding="ascii")
        print(f"wrote {args.out}")
    return rep


if __name__ == "__main__":
    main()
