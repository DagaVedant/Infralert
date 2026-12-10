"""Train Infralert pothole/crack YOLO detector on the converted RDD dataset."""

from __future__ import annotations

# Use the OS certificate store so downloads work behind TLS-scanning antivirus (e.g. Norton).
import truststore

truststore.inject_into_ssl()

import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = Path(__file__).resolve().parent
DEFAULT_DATA = MODEL_DIR / "data" / "yolo" / "rdd.yaml"
DEFAULT_RUNS = MODEL_DIR / "runs"

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train Infralert RDD YOLO detector")
    p.add_argument("--model", default="yolo11n.pt", help="Ultralytics model weights or yaml")
    p.add_argument("--data", default=str(DEFAULT_DATA), help="Dataset yaml path")
    p.add_argument("--epochs", type=int, default=100)
    p.add_argument("--imgsz", type=int, default=640)
    p.add_argument("--batch", type=int, default=48)  # 64 peaks GPU throughput but OOMs on box-heavy batches (16 GB RTX 5080)
    p.add_argument("--name", default="rdd_y11n", help="Run name under model/runs/")
    p.add_argument("--workers", type=int, default=12)
    p.add_argument(
        "--cache",
        default="disk",
        choices=["disk", "ram", "none"],
        help="Image cache: disk (decoded .npy next to images, ~25 GB), ram, or none",
    )
    p.add_argument("--device", default="0")
    p.add_argument("--patience", type=int, default=20)
    p.add_argument(
        "--hours",
        type=float,
        default=None,
        help="Wall-clock training budget; overrides --epochs and fits the LR schedule to it",
    )
    p.add_argument(
        "--fraction",
        type=float,
        default=1.0,
        help="Fraction of dataset to use (smoke runs)",
    )
    p.add_argument(
        "--no-phone-aug",
        action="store_true",
        help="Disable phone-through-windshield Albumentations patch",
    )
    p.add_argument(
        "--resume",
        action="store_true",
        help="Resume from model/runs/<name>/weights/last.pt",
    )
    return p.parse_args()


def _print_metrics(metrics) -> None:
    """Print final val mAP50 / mAP50-95 overall and per class when available."""
    if metrics is None:
        print("No validation metrics available.")
        return

    results = getattr(metrics, "results_dict", None)
    if isinstance(results, dict):
        for key in ("metrics/mAP50(B)", "metrics/mAP50-95(B)"):
            if key in results:
                print(f"{key}: {results[key]:.4f}")
        # Fall back to any mAP keys present.
        if "metrics/mAP50(B)" not in results:
            for k, v in results.items():
                if "mAP" in str(k):
                    print(f"{k}: {v}")

    names = getattr(metrics, "names", None) or {}
    summary = getattr(metrics, "summary", None)
    if callable(summary):
        try:
            rows = summary()
        except Exception:
            rows = None
        if rows:
            print("Per-class val metrics:")
            for row in rows:
                cls = row.get("Class", "?")
                map50 = row.get("mAP50", row.get("Box-mAP50"))
                map5095 = row.get("mAP50-95", row.get("Box-mAP50-95"))
                print(f"  {cls}: mAP50={map50} mAP50-95={map5095}")
            return

    # shortcut: older DetMetrics without summary(); print maps array if present
    maps = getattr(metrics, "maps", None)
    if maps is not None and names:
        print("Per-class mAP50-95:")
        for i, v in enumerate(maps):
            print(f"  {names.get(i, i)}: {float(v):.4f}")


def main() -> None:
    args = parse_args()
    data_path = Path(args.data)
    if not data_path.is_absolute():
        data_path = (REPO_ROOT / data_path).resolve()

    run_dir = DEFAULT_RUNS / args.name
    last_pt = run_dir / "weights" / "last.pt"

    if not args.no_phone_aug:
        from phone_aug import install_phone_aug

        install_phone_aug()

    from ultralytics import YOLO

    if args.resume:
        if not last_pt.is_file():
            raise SystemExit(f"--resume requested but missing checkpoint: {last_pt}")
        model = YOLO(str(last_pt))
        resume = True
        exist_ok = True
    else:
        model = YOLO(args.model)
        resume = False
        exist_ok = False

    metrics = model.train(
        data=str(data_path),
        epochs=args.epochs,
        time=args.hours,
        imgsz=args.imgsz,
        batch=args.batch,
        project=str(DEFAULT_RUNS),
        name=args.name,
        exist_ok=exist_ok,
        workers=args.workers,
        device=args.device,
        patience=args.patience,
        fraction=args.fraction,
        resume=resume,
        seed=42,
        deterministic=False,
        cos_lr=True,
        close_mosaic=10,
        amp=True,
        cache=False if args.cache == "none" else args.cache,
        plots=True,
        hsv_h=0.015,
        hsv_s=0.6,
        hsv_v=0.5,
        degrees=2.0,
        translate=0.1,
        scale=0.5,
        shear=0.0,
        perspective=0.0005,
        flipud=0.0,
        fliplr=0.5,
        mosaic=1.0,
        mixup=0.0,
    )

    best_pt = run_dir / "weights" / "best.pt"
    print(f"best.pt: {best_pt}")
    _print_metrics(metrics)


if __name__ == "__main__":
    main()
