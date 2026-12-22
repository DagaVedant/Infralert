"""Evaluate an Infralert YOLO detector on random-test and Czech held-out splits."""

from __future__ import annotations

# Use the OS certificate store so downloads work behind TLS-scanning antivirus (e.g. Norton).
import truststore

truststore.inject_into_ssl()

import argparse
import json
import shutil
from pathlib import Path
from typing import Any

import numpy as np
from ultralytics import YOLO

REPO_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DATA_RANDOM = MODEL_DIR / "data" / "yolo" / "rdd.yaml"
DEFAULT_DATA_CZECH = MODEL_DIR / "data" / "yolo" / "rdd_czech.yaml"
DEFAULT_WORKERS = 4


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Evaluate Infralert detector on test splits")
    p.add_argument("--weights", required=True, help="Path to .pt or .onnx weights")
    p.add_argument(
        "--data-random",
        default=str(DEFAULT_DATA_RANDOM),
        help="Dataset yaml for random test split",
    )
    p.add_argument(
        "--data-czech",
        default=str(DEFAULT_DATA_CZECH),
        help="Dataset yaml for unseen-country Czech split",
    )
    p.add_argument("--imgsz", type=int, default=640)
    p.add_argument(
        "--conf-op",
        type=float,
        default=0.40,
        help="App operating confidence threshold for P/R",
    )
    p.add_argument(
        "--out",
        default=None,
        help="Output dir (default model/reports/<weights stem>)",
    )
    p.add_argument("--workers", type=int, default=DEFAULT_WORKERS)
    p.add_argument("--device", default="")
    p.add_argument("--batch", type=int, default=16)
    return p.parse_args()


def _resolve(path: str | Path) -> Path:
    path = Path(path)
    if path.is_absolute():
        return path
    return (REPO_ROOT / path).resolve()


def _load_yaml_names(data: Path) -> dict[int, str]:
    """Read class names from a dataset yaml (prefer over model.names for reports)."""
    try:
        import yaml  # ultralytics ships pyyaml
    except ImportError:
        return {}
    raw = yaml.safe_load(data.read_text(encoding="utf-8")) or {}
    names = raw.get("names") or {}
    if isinstance(names, dict):
        return {int(k): str(v) for k, v in names.items()}
    if isinstance(names, list):
        return {i: str(n) for i, n in enumerate(names)}
    return {}


def _class_names(metrics, data: Path | None = None) -> dict[int, str]:
    from_yaml = _load_yaml_names(data) if data is not None else {}
    if from_yaml:
        return from_yaml
    names = getattr(metrics, "names", None) or {}
    if isinstance(names, dict):
        return {int(k): str(v) for k, v in names.items()}
    return {i: str(n) for i, n in enumerate(names)}


def _pr_at_conf(metrics, conf_op: float, names: dict[int, str]) -> dict[str, Any]:
    """Precision/recall at conf_op from IoU=0.5 confidence curves.

    Ultralytics mean_results() reports P/R at the confidence that maximizes
    mean F1. The app uses a fixed operating threshold (default 0.40), so we
    read P/R from box.p_curve / box.r_curve at that confidence instead. Those
    curves are built from (tp@IoU0.5, conf, pred_cls, target_cls).
    """
    box = getattr(metrics, "box", None)
    empty = {
        "overall": {"precision": 0.0, "recall": 0.0},
        "per_class": {names.get(i, str(i)): {"precision": 0.0, "recall": 0.0} for i in names},
    }
    if box is None or not hasattr(box, "p_curve") or len(getattr(box, "p_curve", [])) == 0:
        return empty

    px = np.asarray(box.px, dtype=float)
    idx = int(np.argmin(np.abs(px - conf_op)))
    p_curve = np.asarray(box.p_curve, dtype=float)
    r_curve = np.asarray(box.r_curve, dtype=float)
    ap_idx = list(box.ap_class_index)

    per_class: dict[str, dict[str, float]] = {}
    ps: list[float] = []
    rs: list[float] = []
    for row, cls_id in enumerate(ap_idx):
        if int(cls_id) not in names:
            continue
        name = names[int(cls_id)]
        p = float(p_curve[row, idx]) if row < p_curve.shape[0] else 0.0
        r = float(r_curve[row, idx]) if row < r_curve.shape[0] else 0.0
        per_class[name] = {"precision": p, "recall": r}
        ps.append(p)
        rs.append(r)

    # Classes with no GT do not appear in ap_class_index; fill zeros.
    for i, name in names.items():
        per_class.setdefault(name, {"precision": 0.0, "recall": 0.0})

    return {
        "overall": {
            "precision": float(np.mean(ps)) if ps else 0.0,
            "recall": float(np.mean(rs)) if rs else 0.0,
        },
        "per_class": per_class,
    }


SWEEP_CONFS = tuple(round(0.15 + 0.05 * i, 2) for i in range(10))  # 0.15 to 0.60


def sweep_pr(metrics, names: dict[int, str], confs=SWEEP_CONFS) -> list[dict[str, Any]]:
    """Precision and recall per class at each confidence, for picking thresholds."""
    rows = []
    for c in confs:
        pr = _pr_at_conf(metrics, c, names)
        rows.append({"conf": c, "overall": pr["overall"], "per_class": pr["per_class"]})
    return rows


def _map_metrics(metrics, names: dict[int, str]) -> dict[str, Any]:
    box = getattr(metrics, "box", None)
    overall = {
        "mAP50": float(getattr(box, "map50", 0.0) or 0.0) if box is not None else 0.0,
        "mAP50-95": float(getattr(box, "map", 0.0) or 0.0) if box is not None else 0.0,
    }
    per_class: dict[str, dict[str, float]] = {
        names.get(i, str(i)): {"mAP50": 0.0, "mAP50-95": 0.0} for i in names
    }
    if box is not None and len(getattr(box, "ap_class_index", [])):
        ap50 = np.asarray(box.ap50)
        ap = np.asarray(box.ap)
        for row, cls_id in enumerate(box.ap_class_index):
            if int(cls_id) not in names:
                continue
            name = names[int(cls_id)]
            per_class[name] = {
                "mAP50": float(ap50[row]) if row < len(ap50) else 0.0,
                "mAP50-95": float(ap[row]) if row < len(ap) else 0.0,
            }
    return {"overall": overall, "per_class": per_class}


def _run_val(
    model: YOLO,
    data: Path,
    *,
    imgsz: int,
    workers: int,
    batch: int,
    device: str,
    project: Path,
    name: str,
) -> Any:
    kwargs: dict[str, Any] = dict(
        data=str(data),
        split="test",
        imgsz=imgsz,
        workers=workers,
        batch=batch,
        plots=True,
        save_json=False,
        project=str(project),
        name=name,
        exist_ok=True,
        verbose=True,
    )
    if device != "":
        kwargs["device"] = device
    return model.val(**kwargs)


def _copy_confusion_plots(run_dir: Path, dest: Path, prefix: str) -> list[str]:
    dest.mkdir(parents=True, exist_ok=True)
    copied: list[str] = []
    for pattern in ("confusion_matrix.png", "confusion_matrix_normalized.png"):
        src = run_dir / pattern
        if src.is_file():
            out = dest / f"{prefix}_{pattern}"
            shutil.copy2(src, out)
            copied.append(out.name)
    return copied


def _collect_split(
    model: YOLO,
    data: Path,
    split_key: str,
    args: argparse.Namespace,
    out_dir: Path,
) -> dict[str, Any]:
    project = out_dir / "_ultralytics"
    metrics = _run_val(
        model,
        data,
        imgsz=args.imgsz,
        workers=args.workers,
        batch=args.batch,
        device=args.device,
        project=project,
        name=split_key,
    )
    names = _class_names(metrics, data)
    maps = _map_metrics(metrics, names)
    pr = _pr_at_conf(metrics, args.conf_op, names)
    plots = _copy_confusion_plots(project / split_key, out_dir, split_key)

    per_class: dict[str, dict[str, float]] = {}
    for name in names.values():
        per_class[name] = {
            "mAP50": maps["per_class"].get(name, {}).get("mAP50", 0.0),
            "mAP50-95": maps["per_class"].get(name, {}).get("mAP50-95", 0.0),
            "precision": pr["per_class"].get(name, {}).get("precision", 0.0),
            "recall": pr["per_class"].get(name, {}).get("recall", 0.0),
        }

    return {
        "data": str(data),
        "split": "test",
        "conf_op": args.conf_op,
        "overall": {
            "mAP50": maps["overall"]["mAP50"],
            "mAP50-95": maps["overall"]["mAP50-95"],
            "precision": pr["overall"]["precision"],
            "recall": pr["overall"]["recall"],
        },
        "per_class": per_class,
        "sweep": sweep_pr(metrics, names),
        "confusion_matrix_plots": plots,
    }


def _fmt(x: float) -> str:
    return f"{x:.4f}"


def write_metrics_md(payload: dict[str, Any], path: Path) -> None:
    lines = [
        "# Evaluation metrics",
        "",
        f"Weights: `{payload['weights']}`",
        f"imgsz: {payload['imgsz']}",
        f"Operating conf: {payload['conf_op']}",
        "",
    ]
    for split_key, title in (
        ("random_test", "Random test split"),
        ("czech_test", "Unseen-country Czech split"),
    ):
        block = payload["splits"][split_key]
        lines.append(f"## {title}")
        lines.append("")
        lines.append("| class | mAP50 | mAP50-95 | P@conf | R@conf |")
        lines.append("|---|---:|---:|---:|---:|")
        o = block["overall"]
        lines.append(
            "| overall | "
            f"{_fmt(o['mAP50'])} | {_fmt(o['mAP50-95'])} | "
            f"{_fmt(o['precision'])} | {_fmt(o['recall'])} |"
        )
        for name, row in block["per_class"].items():
            lines.append(
                f"| {name} | {_fmt(row['mAP50'])} | {_fmt(row['mAP50-95'])} | "
                f"{_fmt(row['precision'])} | {_fmt(row['recall'])} |"
            )
        lines.append("")
        if block.get("sweep"):
            lines.append("Confidence sweep, precision / recall per class")
            lines.append("")
            cls = list(block["per_class"])
            lines.append("| conf | " + " | ".join(cls) + " |")
            lines.append("|---:|" + "---:|" * len(cls))
            for row in block["sweep"]:
                cells = [f"{row['per_class'][n]['precision']:.2f} / {row['per_class'][n]['recall']:.2f}" for n in cls]
                lines.append(f"| {row['conf']:.2f} | " + " | ".join(cells) + " |")
            lines.append("")
        if block.get("confusion_matrix_plots"):
            lines.append("Confusion matrix plots: " + ", ".join(f"`{p}`" for p in block["confusion_matrix_plots"]))
            lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    args = parse_args()
    weights = _resolve(args.weights)
    if not weights.is_file():
        raise SystemExit(f"weights not found: {weights}")

    data_random = _resolve(args.data_random)
    data_czech = _resolve(args.data_czech)
    for p, label in ((data_random, "data-random"), (data_czech, "data-czech")):
        if not p.is_file():
            raise SystemExit(f"{label} not found: {p}")

    out_dir = _resolve(args.out) if args.out else (MODEL_DIR / "reports" / weights.stem)
    out_dir.mkdir(parents=True, exist_ok=True)

    model = YOLO(str(weights))
    payload: dict[str, Any] = {
        "weights": str(weights),
        "imgsz": args.imgsz,
        "conf_op": args.conf_op,
        "splits": {
            "random_test": _collect_split(model, data_random, "random_test", args, out_dir),
            "czech_test": _collect_split(model, data_czech, "czech_test", args, out_dir),
        },
    }

    metrics_json = out_dir / "metrics.json"
    metrics_md = out_dir / "metrics.md"
    metrics_json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    write_metrics_md(payload, metrics_md)
    print(f"Wrote {metrics_json}")
    print(f"Wrote {metrics_md}")


if __name__ == "__main__":
    main()
