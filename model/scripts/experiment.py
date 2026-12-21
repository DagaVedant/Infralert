"""Run one training experiment: train, evaluate on the US split, promote only if better.

Chains train.py -> evaluate.py -> (conditionally) export_onnx.py as subprocesses.
Exports when the new US test recall (splits.random_test.overall.recall) is
strictly higher than the recall in the current report (model/reports/rdd_y11n_us).
The export goes to model/runs/<name>/export. Only --promote writes over the app's
model in model/artifacts, and only at the app's input size.
Standard library only.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
MODEL_DIR = SCRIPTS_DIR.parent
RUNS_DIR = MODEL_DIR / "runs"
REPORTS_DIR = MODEL_DIR / "reports"
APP_POSTPROCESS = MODEL_DIR.parent / "app" / "src" / "lib" / "vision" / "modelPostprocess.ts"
DEFAULT_US_DATA = MODEL_DIR / "data" / "yolo" / "rdd_us.yaml"
DEFAULT_CZECH_DATA = MODEL_DIR / "data" / "yolo" / "rdd_czech.yaml"
DEFAULT_CURRENT_REPORT = REPORTS_DIR / "rdd_y11n_us" / "metrics.json"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Run one train/eval/export experiment")
    p.add_argument("--imgsz", type=int, default=960, help="Training and eval image size")
    p.add_argument("--name", default="rdd_y11n_960", help="Run name under model/runs/")
    p.add_argument("--data-us", default=str(DEFAULT_US_DATA), help="US dataset yaml for eval")
    p.add_argument(
        "--data-czech",
        default=str(DEFAULT_CZECH_DATA),
        help="Czech dataset yaml (evaluate.py always evaluates both splits)",
    )
    p.add_argument(
        "--current-report",
        default=str(DEFAULT_CURRENT_REPORT),
        help="metrics.json of the current model to compare against",
    )
    p.add_argument(
        "--promote",
        action="store_true",
        help="Export over the app's model in model/artifacts (needs the app's input size)",
    )
    p.add_argument("--dry-run", action="store_true", help="Print commands, run nothing")
    return p.parse_args(argv)


def ensure_us_data(path: Path) -> None:
    """Write the US-only eval yaml from us_test.txt when it is missing."""
    split = path.parent / "us_test.txt"
    if path.exists() or not split.exists():
        return
    path.write_text(
        f"path: {path.parent.as_posix()}\ntrain: images/train\nval: images/val\n"
        "test: us_test.txt\nnames:\n  0: pothole\n  1: crack\n",
        encoding="utf-8",
    )


def best_weights(name: str) -> Path:
    return RUNS_DIR / name / "weights" / "best.pt"


def report_dir(name: str) -> Path:
    return REPORTS_DIR / f"{name}_us"


def train_cmd(args: argparse.Namespace) -> list[str]:
    return [
        str(SCRIPTS_DIR / "train.py"),
        "--imgsz",
        str(args.imgsz),
        "--name",
        args.name,
    ]


def eval_cmd(args: argparse.Namespace) -> list[str]:
    return [
        str(SCRIPTS_DIR / "evaluate.py"),
        "--weights",
        str(best_weights(args.name)),
        "--imgsz",
        str(args.imgsz),
        "--data-random",
        args.data_us,
        "--data-czech",
        args.data_czech,
        "--out",
        str(report_dir(args.name)),
    ]


def export_cmd(args: argparse.Namespace) -> list[str]:
    return [
        str(SCRIPTS_DIR / "export_onnx.py"),
        "--weights",
        str(best_weights(args.name)),
        "--imgsz",
        str(args.imgsz),
        "--out",
        str(MODEL_DIR / "artifacts" if args.promote else RUNS_DIR / args.name / "export"),
    ]


def app_model_size() -> int:
    """The input size the app feeds its model."""
    match = re.search(r"MODEL_SIZE = (\d+)", APP_POSTPROCESS.read_text(encoding="utf-8"))
    if not match:
        raise SystemExit(f"MODEL_SIZE not found in {APP_POSTPROCESS}")
    return int(match.group(1))


def us_recall(metrics: dict) -> float:
    """US test recall from an evaluate.py metrics.json payload."""
    return float(metrics["splits"]["random_test"]["overall"]["recall"])


def load_recall(report_path: Path | str) -> float:
    metrics = json.loads(Path(report_path).read_text(encoding="utf-8"))
    return us_recall(metrics)


def run_step(cmd: list[str]) -> None:
    print("Running:", " ".join([sys.executable, *cmd]))
    subprocess.run([sys.executable, *cmd], check=True)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    if args.promote and args.imgsz != app_model_size():
        raise SystemExit(f"Refusing to promote: --imgsz {args.imgsz} but the app uses {app_model_size()}")
    steps = (
        ("train", train_cmd(args)),
        ("evaluate", eval_cmd(args)),
        ("export", export_cmd(args)),
    )
    if args.dry_run:
        for label, cmd in steps:
            print(f"[dry-run] {label}: " + " ".join([sys.executable, *cmd]))
        print(
            "[dry-run] export runs only if the new US recall is strictly higher "
            "than the current report's."
        )
        return

    ensure_us_data(Path(args.data_us))
    current_recall = load_recall(args.current_report)
    print(f"Current US recall: {current_recall:.4f} ({args.current_report})")

    run_step(steps[0][1])
    run_step(steps[1][1])

    new_recall = load_recall(report_dir(args.name) / "metrics.json")
    print(f"New US recall: {new_recall:.4f}")

    if new_recall > current_recall:
        verb = "promoting" if args.promote else "exporting"
        print(f"US recall improved ({current_recall:.4f} -> {new_recall:.4f}); {verb}.")
        run_step(steps[2][1])
    else:
        print(
            f"Keeping current model: new US recall {new_recall:.4f} is not "
            f"strictly higher than {current_recall:.4f}."
        )


if __name__ == "__main__":
    main()