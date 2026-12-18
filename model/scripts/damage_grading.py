"""Build a damage-grading YOLO set: pothole, alligator crack, line crack.

Reuses the RDD2022 helpers in prepare_rdd.py (split, background cap, box
conversion, image copy) with a 3-class label map. Raw labels were checked
against the train annotations under model/data/RDD2022 (object counts):

    D40  pothole            -> pothole          (e.g. Japan 2243, India 3187)
    D20  alligator crack    -> alligator_crack  (e.g. Japan 6199, US 834)
    D00  longitudinal crack -> line_crack       (e.g. Japan 4049, US 6750)
    D10  transverse crack   -> line_crack       (e.g. Japan 3979, US 3295)

Other codes in the data (D01, D11, D0w0, D43, D44, D50, Repair, rotation) are
not graded and are dropped; the report lists them as unmapped.

Usage:
    python damage_grading.py --dry-run          # scan labels, print counts, write nothing
    python damage_grading.py --out model/data/yolo_grading

Standard library plus cv2 (through prepare_rdd). No training, no GPU.
"""

from __future__ import annotations

import argparse
import json
import shutil
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Optional

import prepare_rdd as pr

GRADE_MAP = {"D40": 0, "D20": 1, "D00": 2, "D10": 2}
GRADE_NAMES = {0: "pothole", 1: "alligator_crack", 2: "line_crack"}
DEFAULT_COUNTRIES = tuple(c for c in pr.COUNTRIES_ALL if c not in pr.EXCLUDED_COUNTRIES)
DEFAULT_OUT = pr.MODEL_ROOT / "data" / "yolo_grading"


def grade_class(name: str) -> Optional[int]:
    """Map a raw RDD label to a grading class id, or None if not graded."""
    return GRADE_MAP.get(name)


def count_source_labels(rdd_root: Path, countries: tuple[str, ...]) -> Counter:
    """Count every raw object label in the annotations, mapped or not."""
    counts: Counter = Counter()
    for country in countries:
        _images, xmls = pr._country_paths(rdd_root, country)
        if not xmls.is_dir():
            continue
        for xml_path in xmls.glob("*.xml"):
            for obj in ET.parse(xml_path).getroot().findall("object"):
                counts[(obj.findtext("name") or "").strip()] += 1
    return counts


def plan(rdd_root: Path, countries: tuple[str, ...]) -> list[dict]:
    """Records kept for grading, with splits assigned and backgrounds capped."""
    records = {c: pr.collect_country_records(rdd_root, c, mapper=grade_class) for c in countries}
    return pr.apply_background_cap(pr.assign_splits(records))


def summarize(records: list[dict]) -> dict:
    """Per split: images, backgrounds, boxes per class and images containing each class."""
    names = list(GRADE_NAMES.values())
    stats = {
        split: {
            "images": 0,
            "backgrounds": 0,
            "boxes": {n: 0 for n in names},
            "images_with_class": {n: 0 for n in names},
        }
        for split in pr.SPLITS
    }
    for rec in records:
        s = stats[rec["split"]]
        s["images"] += 1
        s["backgrounds"] += int(rec["is_background"])
        present = set()
        for cls_id, *_ in rec["boxes"]:
            name = GRADE_NAMES[cls_id]
            s["boxes"][name] += 1
            present.add(name)
        for name in present:
            s["images_with_class"][name] += 1
    return stats


def format_report(stats: dict, raw: Counter) -> list[str]:
    names = list(GRADE_NAMES.values())
    head = f"{'split':<12} {'images':>8} {'bg':>7} " + " ".join(f"{n:>16}" for n in names)
    lines = ["boxes per class", head, "-" * len(head)]
    for split in pr.SPLITS:
        s = stats[split]
        row = " ".join(f"{s['boxes'][n]:>16}" for n in names)
        lines.append(f"{split:<12} {s['images']:>8} {s['backgrounds']:>7} {row}")
    lines += ["", "images containing each class", head, "-" * len(head)]
    for split in pr.SPLITS:
        s = stats[split]
        row = " ".join(f"{s['images_with_class'][n]:>16}" for n in names)
        lines.append(f"{split:<12} {s['images']:>8} {s['backgrounds']:>7} {row}")
    unmapped = {k: v for k, v in raw.items() if grade_class(k) is None}
    lines += ["", "raw labels in source (count)"]
    lines += [f"  {k or '(empty)':<12} {v:>8}" for k, v in sorted(raw.items())]
    lines.append(f"unmapped labels (dropped): {sum(unmapped.values())} boxes, {', '.join(sorted(unmapped)) or 'none'}")
    return lines


def write_yaml(out_root: Path) -> None:
    path_abs = str(out_root.resolve()).replace("\\", "/")
    names_block = "\n".join(f"  {k}: {v}" for k, v in GRADE_NAMES.items())
    text = (
        f"path: {path_abs}\n"
        "train: images/train\n"
        "val: images/val\n"
        "test: images/test\n"
        f"names:\n{names_block}\n"
    )
    (out_root / "rdd_grading.yaml").write_text(text, encoding="ascii")


def build(rdd_root: Path, out_root: Path, countries: tuple[str, ...], workers: int, clean: bool) -> dict:
    kept = plan(rdd_root, countries)
    if clean and out_root.exists():
        shutil.rmtree(out_root)
    pr.ensure_split_dirs(out_root)

    def write(rec: dict) -> None:
        img_dst = out_root / "images" / rec["split"] / rec["name"]
        lbl_dst = out_root / "labels" / rec["split"] / f"{rec['stem']}.txt"
        pr.copy_or_resize_image(rec["image_path"], img_dst)
        pr.write_label_file(lbl_dst, rec["boxes"])

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(write, kept))
    write_yaml(out_root)
    stats = summarize(kept)
    (out_root / "grading_stats.json").write_text(json.dumps(stats, indent=2) + "\n", encoding="ascii")
    return stats


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Build the 3-class damage grading set from RDD2022")
    p.add_argument("--rdd-root", type=Path, default=pr.RDD_ROOT, help="path to RDD2022 root")
    p.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output YOLO dataset root")
    p.add_argument("--countries", nargs="+", default=list(DEFAULT_COUNTRIES), help="countries to include")
    p.add_argument("--clean", action="store_true", help="delete existing output before writing")
    p.add_argument("--workers", type=int, default=pr.COPY_WORKERS, help="copy/resize threads")
    p.add_argument("--dry-run", action="store_true", help="scan labels and print the plan, write nothing")
    return p.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> dict:
    args = parse_args(argv)
    if not args.rdd_root.is_dir():
        raise SystemExit(f"RDD2022 root not found: {args.rdd_root}")
    countries = tuple(args.countries)
    raw = count_source_labels(args.rdd_root, countries)

    if args.dry_run:
        stats = summarize(plan(args.rdd_root, countries))
        for line in format_report(stats, raw):
            print(line)
        print(f"[dry-run] nothing written; a real run would write to {args.out}")
        return stats

    stats = build(args.rdd_root, args.out, countries, args.workers, args.clean)
    for line in format_report(stats, raw):
        print(line)
    print(f"wrote {args.out / 'rdd_grading.yaml'} and {args.out / 'grading_stats.json'}")
    return stats


if __name__ == "__main__":
    main()
