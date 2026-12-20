"""Export Infralert YOLO weights to ONNX (FP32 / FP16 / dynamic INT8) and report."""

from __future__ import annotations

# Use the OS certificate store so downloads work behind TLS-scanning antivirus (e.g. Norton).
import truststore

truststore.inject_into_ssl()

import argparse
import json
import shutil
import time
from pathlib import Path
from typing import Any

import numpy as np
import onnx
import onnxruntime as ort
from ultralytics import YOLO

REPO_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = Path(__file__).resolve().parents[1]
DEFAULT_WEIGHTS = MODEL_DIR / "runs" / "rdd_y11n" / "weights" / "best.pt"
DEFAULT_OUT = MODEL_DIR / "artifacts"
STEM = "infralert_y11s"


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Export Infralert YOLO to ONNX variants")
    p.add_argument("--weights", default=str(DEFAULT_WEIGHTS), help="Trained .pt weights")
    p.add_argument("--imgsz", type=int, default=640)
    p.add_argument("--opset", type=int, default=17)
    p.add_argument("--out", default=str(DEFAULT_OUT), help="Artifact output directory")
    p.add_argument(
        "--val",
        action="store_true",
        help="Measure mAP50 on the random test split for each ONNX variant",
    )
    p.add_argument(
        "--data-random",
        default=str(MODEL_DIR / "data" / "yolo" / "rdd.yaml"),
        help="Dataset yaml used when --val is set",
    )
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--device", default="")
    p.add_argument("--batch", type=int, default=8)
    return p.parse_args()


def _resolve(path: str | Path) -> Path:
    path = Path(path)
    if path.is_absolute():
        return path
    return (REPO_ROOT / path).resolve()


def export_fp32(weights: Path, out_dir: Path, imgsz: int, opset: int) -> Path:
    model = YOLO(str(weights))
    exported = model.export(
        format="onnx",
        imgsz=imgsz,
        opset=opset,
        nms=False,
        simplify=True,
        dynamic=False,
        half=False,
    )
    src = Path(exported)
    dest = out_dir / f"{STEM}_fp32.onnx"
    if src.resolve() != dest.resolve():
        shutil.move(str(src), str(dest))
    return dest


def convert_fp16(fp32_path: Path, out_dir: Path) -> Path:
    # Prefer onnxruntime.transformers float16: onnxconverter-common hits Resize
    # cast mismatches on YOLO11 graphs. keep_io_types keeps app IO as float32.
    from onnxruntime.transformers.float16 import convert_float_to_float16

    model = onnx.load(str(fp32_path))
    model_fp16 = convert_float_to_float16(model, keep_io_types=True)
    dest = out_dir / f"{STEM}_fp16.onnx"
    onnx.save(model_fp16, str(dest))
    return dest


def convert_int8(fp32_path: Path, out_dir: Path) -> Path:
    from onnxruntime.quantization import QuantType, quantize_dynamic

    dest = out_dir / f"{STEM}_int8.onnx"
    # shortcut: dynamic weight-only INT8, upgrade to calibrated static INT8 if
    # mAP50 drops more than 2 points vs fp32 on the real RDD test split.
    quantize_dynamic(
        model_input=str(fp32_path),
        model_output=str(dest),
        weight_type=QuantType.QUInt8,
    )
    return dest


def _io_info(session: ort.InferenceSession) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    def one(meta) -> dict[str, Any]:
        shape = []
        for d in meta.shape:
            if isinstance(d, str) or d is None:
                shape.append(d if d is not None else None)
            else:
                shape.append(int(d))
        return {"name": meta.name, "shape": shape, "type": meta.type}

    return [one(i) for i in session.get_inputs()], [one(o) for o in session.get_outputs()]


def benchmark_variant(path: Path, imgsz: int, runs: int = 20) -> dict[str, Any]:
    size_bytes = path.stat().st_size
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    inputs, outputs = _io_info(session)
    in_meta = session.get_inputs()[0]
    # Build a concrete feed from the declared shape (replace dynamic dims with imgsz/1).
    feed_shape = []
    for d in in_meta.shape:
        if isinstance(d, int) and d > 0:
            feed_shape.append(d)
        else:
            # NCHW: batch->1, spatial->imgsz, channels->3
            feed_shape.append(1 if len(feed_shape) == 0 else (3 if len(feed_shape) == 1 else imgsz))
    # Prefer NCHW [1,3,H,W] when channel dim is ambiguous.
    if len(feed_shape) == 4 and feed_shape[1] not in (1, 3) and feed_shape[-1] in (1, 3):
        feed_shape = [feed_shape[0], feed_shape[-1], feed_shape[1], feed_shape[2]]
    if len(feed_shape) == 4 and feed_shape[1] not in (1, 3):
        feed_shape = [1, 3, imgsz, imgsz]

    x = np.random.randn(*feed_shape).astype(np.float32)
    feed = {in_meta.name: x}
    # Warmup
    session.run(None, feed)
    times: list[float] = []
    for _ in range(runs):
        t0 = time.perf_counter()
        session.run(None, feed)
        times.append((time.perf_counter() - t0) * 1000.0)
    out_sample = session.run(None, feed)
    out_shapes = [list(a.shape) for a in out_sample]
    return {
        "path": str(path),
        "size_bytes": size_bytes,
        "size_mb": round(size_bytes / (1024 * 1024), 3),
        "loads_cpu": True,
        "inputs": inputs,
        "outputs": [{**o, "runtime_shape": out_shapes[i] if i < len(out_shapes) else None} for i, o in enumerate(outputs)],
        "cpu_ms_mean": round(float(np.mean(times)), 3),
        "cpu_ms_std": round(float(np.std(times)), 3),
        "cpu_ms_runs": runs,
    }


def maybe_val_map50(
    onnx_path: Path,
    data_random: Path,
    imgsz: int,
    workers: int,
    batch: int,
    device: str,
    scratch: Path,
) -> float | None:
    """mAP50 on yaml test split only (spec 9.1 size/accuracy tradeoff)."""
    model = YOLO(str(onnx_path))
    kwargs: dict[str, Any] = dict(
        data=str(data_random),
        split="test",
        imgsz=imgsz,
        workers=workers,
        batch=batch,
        plots=False,
        project=str(scratch),
        name=onnx_path.stem,
        exist_ok=True,
        verbose=False,
    )
    if device != "":
        kwargs["device"] = device
    metrics = model.val(**kwargs)
    box = getattr(metrics, "box", None)
    if box is None:
        return 0.0
    return float(getattr(box, "map50", 0.0) or 0.0)


def verify_output_layout(session: ort.InferenceSession, nc: int, imgsz: int) -> dict[str, Any]:
    """Confirm YOLO export layout [1, 4+nc, N] (cx,cy,w,h,class scores), no objectness."""
    in_meta = session.get_inputs()[0]
    feed_shape = [1, 3, imgsz, imgsz]
    x = np.zeros(feed_shape, dtype=np.float32)
    outs = session.run(None, {in_meta.name: x})
    shape = list(outs[0].shape)
    note = (
        "output layout is [1, 4+nc, N] (cx, cy, w, h, class scores) with no objectness; "
        "NMS is applied in JS"
    )
    ok = len(shape) == 3 and shape[0] == 1 and shape[1] == 4 + nc
    return {
        "verified": bool(ok),
        "output_shape": shape,
        "expected_channels": 4 + nc,
        "nc": nc,
        "note": note,
    }


def write_model_meta(
    out_dir: Path,
    *,
    names: dict[int, str],
    imgsz: int,
    session: ort.InferenceSession,
    layout: dict[str, Any],
) -> Path:
    inputs, outputs = _io_info(session)
    in0 = inputs[0]
    out0 = outputs[0]
    # Prefer runtime-verified shape when present.
    out_shape = layout.get("output_shape") or out0.get("shape")
    meta = {
        "class_names": [names[i] for i in sorted(names)],
        "imgsz": imgsz,
        "input_name": in0["name"],
        "input_shape": in0["shape"],
        "output_name": out0["name"],
        "output_shape": out_shape,
        "letterbox": {"pad_value": 114, "stride": 32},
        "conf_thresholds": {"detect": 0.40, "pothole": 0.30, "crack": 0.40, "weak": 0.25},
        "nms_iou": 0.5,
        "output_layout_note": layout["note"],
        "output_layout_verified": layout["verified"],
        "nms_in_model": False,
    }
    path = out_dir / "model_meta.json"
    path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return path


def recommend(variants: list[dict[str, Any]]) -> str | None:
    """Smallest variant that loses less than 2 mAP50 points vs fp32 (spec 9.1)."""
    by_name = {v["name"]: v for v in variants}
    fp32 = by_name.get("fp32")
    if fp32 is None or fp32.get("mAP50") is None:
        return None
    base = float(fp32["mAP50"])
    # Prefer smallest among those within 2 mAP50 of fp32.
    candidates = []
    for v in variants:
        m = v.get("mAP50")
        if m is None:
            continue
        if base - float(m) < 2.0:
            candidates.append(v)
    if not candidates:
        return "fp32"
    return min(candidates, key=lambda v: v["size_bytes"])["name"]


def print_table(variants: list[dict[str, Any]], recommendation: str | None) -> None:
    headers = ("variant", "size_MB", "cpu_ms", "mAP50", "in", "out")
    rows = []
    for v in variants:
        rows.append(
            (
                v["name"],
                f"{v['size_mb']:.3f}",
                f"{v['cpu_ms_mean']:.2f}",
                "n/a" if v.get("mAP50") is None else f"{v['mAP50']:.4f}",
                v["inputs"][0]["name"] if v["inputs"] else "?",
                v["outputs"][0]["name"] if v["outputs"] else "?",
            )
        )
    widths = [max(len(headers[i]), *(len(r[i]) for r in rows)) for i in range(len(headers))]
    fmt = "  ".join(f"{{:{w}}}" for w in widths)
    print(fmt.format(*headers))
    print(fmt.format(*("-" * w for w in widths)))
    for r in rows:
        print(fmt.format(*r))
    if recommendation:
        print(f"Recommended (spec 9.1, <2 mAP50 loss vs fp32, smallest): {recommendation}")


def main() -> None:
    args = parse_args()
    weights = _resolve(args.weights)
    out_dir = _resolve(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    if not weights.is_file():
        raise SystemExit(f"weights not found: {weights}")

    print(f"Exporting FP32 ONNX from {weights}")
    fp32 = export_fp32(weights, out_dir, args.imgsz, args.opset)
    print(f"FP16 from {fp32.name}")
    fp16 = convert_fp16(fp32, out_dir)
    print(f"INT8 from {fp32.name}")
    int8 = convert_int8(fp32, out_dir)

    yolo = YOLO(str(weights))
    names = {int(k): str(v) for k, v in yolo.names.items()}
    nc = len(names)

    variants_paths = [("fp32", fp32), ("fp16", fp16), ("int8", int8)]
    variants: list[dict[str, Any]] = []
    scratch = out_dir / "_tmp_val"
    data_random = _resolve(args.data_random)

    for name, path in variants_paths:
        print(f"Benchmark {name}: {path}")
        info = benchmark_variant(path, args.imgsz)
        info["name"] = name
        info["mAP50"] = None
        if args.val:
            if not data_random.is_file():
                raise SystemExit(f"--val requires data yaml: {data_random}")
            info["mAP50"] = maybe_val_map50(
                path,
                data_random,
                args.imgsz,
                args.workers,
                args.batch,
                args.device,
                scratch,
            )
        variants.append(info)

    session = ort.InferenceSession(str(fp32), providers=["CPUExecutionProvider"])
    layout = verify_output_layout(session, nc, args.imgsz)
    meta_path = write_model_meta(
        out_dir,
        names=names,
        imgsz=args.imgsz,
        session=session,
        layout=layout,
    )

    recommendation = recommend(variants) if args.val else None
    report = {
        "weights": str(weights),
        "imgsz": args.imgsz,
        "opset": args.opset,
        "nms": False,
        "variants": variants,
        "recommendation": recommendation,
        "output_layout": layout,
        "model_meta": str(meta_path),
    }
    report_path = out_dir / "export_report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print_table(variants, recommendation)
    print(f"Wrote {report_path}")
    print(f"Wrote {meta_path}")

    if scratch.exists():
        shutil.rmtree(scratch, ignore_errors=True)


if __name__ == "__main__":
    main()
