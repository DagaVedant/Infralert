"""Convert RDD2022 Pascal VOC annotations to a YOLO dataset."""

from __future__ import annotations

import argparse
import json
import random
import shutil
import xml.etree.ElementTree as ET
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Callable, Iterable, Optional

import cv2

REPO_ROOT = Path(__file__).resolve().parents[2]
MODEL_ROOT = REPO_ROOT / "model"
RDD_ROOT = MODEL_ROOT / "data" / "RDD2022"
YOLO_ROOT = MODEL_ROOT / "data" / "yolo"

COUNTRIES_ALL = (
    "China_Drone",
    "China_MotorBike",
    "Czech",
    "India",
    "Japan",
    "Norway",
    "United_States",
)
EXCLUDED_COUNTRIES = frozenset({"China_Drone"})
HELD_OUT_COUNTRY = "Czech"
SPLITS = ("train", "val", "test", "test_czech")

CLASS_MAP = {
    "D40": 0,  # pothole
    "D00": 1,  # crack
    "D10": 1,
    "D20": 1,
}
CLASS_NAMES = {0: "pothole", 1: "crack"}

MIN_BOX_PX = 4
MAX_LONG_SIDE = 1280
JPEG_QUALITY = 92
BG_FRACTION = 0.15
SPLIT_SEED = 42
COPY_WORKERS = 8


def map_class(name: str) -> Optional[int]:
    """Map an RDD label to YOLO class id, or None if dropped."""
    return CLASS_MAP.get(name)


def voc_box_to_yolo(
    xmin: float,
    ymin: float,
    xmax: float,
    ymax: float,
    img_w: int,
    img_h: int,
    min_size: int = MIN_BOX_PX,
) -> Optional[tuple[float, float, float, float]]:
    """Clip a VOC box to the image and convert to normalized YOLO xywh.

    Returns None if the clipped box is smaller than min_size on either side.
    """
    if img_w <= 0 or img_h <= 0:
        return None

    x1 = max(0.0, min(float(xmin), float(img_w)))
    y1 = max(0.0, min(float(ymin), float(img_h)))
    x2 = max(0.0, min(float(xmax), float(img_w)))
    y2 = max(0.0, min(float(ymax), float(img_h)))

    bw = x2 - x1
    bh = y2 - y1
    if bw < min_size or bh < min_size:
        return None

    xc = (x1 + x2) / 2.0 / img_w
    yc = (y1 + y2) / 2.0 / img_h
    return (xc, yc, bw / img_w, bh / img_h)


def parse_voc_xml(
    xml_path: Path,
    image_path: Optional[Path] = None,
    mapper: Callable[[str], Optional[int]] = map_class,
) -> tuple[int, int, list[tuple[int, float, float, float, float]]]:
    """Parse a Pascal VOC xml into (width, height, yolo_boxes).

    Each yolo box is (class_id, xc, yc, w, h) normalized. Unmapped labels and
    tiny boxes are dropped. If size is missing or zero, read image with cv2.
    """
    root = ET.parse(xml_path).getroot()
    size_el = root.find("size")
    width = 0
    height = 0
    if size_el is not None:
        width = int(float(size_el.findtext("width") or 0))
        height = int(float(size_el.findtext("height") or 0))

    if width <= 0 or height <= 0:
        if image_path is None:
            raise ValueError(f"missing size in {xml_path} and no image_path")
        img = cv2.imread(str(image_path))
        if img is None:
            raise ValueError(f"cannot read image for size fallback: {image_path}")
        height, width = img.shape[:2]

    boxes: list[tuple[int, float, float, float, float]] = []
    for obj in root.findall("object"):
        name = (obj.findtext("name") or "").strip()
        cls_id = mapper(name)
        if cls_id is None:
            continue
        bnd = obj.find("bndbox")
        if bnd is None:
            continue
        xmin = float(bnd.findtext("xmin") or 0)
        ymin = float(bnd.findtext("ymin") or 0)
        xmax = float(bnd.findtext("xmax") or 0)
        ymax = float(bnd.findtext("ymax") or 0)
        yolo = voc_box_to_yolo(xmin, ymin, xmax, ymax, width, height)
        if yolo is None:
            continue
        xc, yc, bw, bh = yolo
        boxes.append((cls_id, xc, yc, bw, bh))

    return width, height, boxes


def split_image_names(
    names: Iterable[str],
    seed: int = SPLIT_SEED,
) -> dict[str, list[str]]:
    """Deterministic 80/10/10 split. Sort by name, then shuffle with seed."""
    ordered = sorted(names)
    rng = random.Random(seed)
    rng.shuffle(ordered)
    n = len(ordered)
    n_train = int(0.8 * n)
    n_val = int(0.1 * n)
    return {
        "train": ordered[:n_train],
        "val": ordered[n_train : n_train + n_val],
        "test": ordered[n_train + n_val :],
    }


def select_backgrounds(
    background_names: list[str],
    split_image_count: int,
    seed: int = SPLIT_SEED,
    fraction: float = BG_FRACTION,
) -> set[str]:
    """Keep at most fraction of split_image_count backgrounds (deterministic)."""
    max_bg = int(fraction * split_image_count)
    if max_bg <= 0 or not background_names:
        return set()
    ordered = sorted(background_names)
    rng = random.Random(seed)
    rng.shuffle(ordered)
    return set(ordered[:max_bg])


def _country_paths(rdd_root: Path, country: str) -> tuple[Path, Path]:
    base = rdd_root / country / "train"
    return base / "images", base / "annotations" / "xmls"


def collect_country_records(
    rdd_root: Path,
    country: str,
    mapper: Callable[[str], Optional[int]] = map_class,
) -> list[dict]:
    """Load image/xml pairs for one country and map boxes."""
    images_dir, xmls_dir = _country_paths(rdd_root, country)
    records: list[dict] = []
    if not images_dir.is_dir():
        return records

    for img_path in sorted(images_dir.glob("*.jpg")):
        xml_path = xmls_dir / f"{img_path.stem}.xml"
        if not xml_path.is_file():
            continue
        _w, _h, boxes = parse_voc_xml(xml_path, img_path, mapper)
        records.append(
            {
                "country": country,
                "name": img_path.name,
                "stem": img_path.stem,
                "image_path": img_path,
                "xml_path": xml_path,
                "boxes": boxes,
                "is_background": len(boxes) == 0,
            }
        )
    return records


def assign_splits(records_by_country: dict[str, list[dict]]) -> list[dict]:
    """Assign split labels per contract (Czech held out; others 80/10/10)."""
    assigned: list[dict] = []

    for country, records in sorted(records_by_country.items()):
        if country in EXCLUDED_COUNTRIES:
            continue
        by_name = {r["name"]: r for r in records}
        if country == HELD_OUT_COUNTRY:
            for name in sorted(by_name):
                rec = dict(by_name[name])
                rec["split"] = "test_czech"
                assigned.append(rec)
            continue

        parts = split_image_names(by_name.keys(), seed=SPLIT_SEED)
        for split, names in parts.items():
            for name in names:
                rec = dict(by_name[name])
                rec["split"] = split
                assigned.append(rec)

    return assigned


def apply_background_cap(records: list[dict]) -> list[dict]:
    """Drop excess backgrounds so each split keeps at most 15% backgrounds."""
    by_split: dict[str, list[dict]] = defaultdict(list)
    for rec in records:
        by_split[rec["split"]].append(rec)

    kept: list[dict] = []
    for split, items in by_split.items():
        positives = [r for r in items if not r["is_background"]]
        backgrounds = [r for r in items if r["is_background"]]
        # bg <= 15% of the final split: bg / (pos + bg) <= f  ->  bg <= pos * f / (1 - f)
        keep_names = select_backgrounds(
            [r["name"] for r in backgrounds],
            split_image_count=round(len(positives) / (1 - BG_FRACTION)),
            seed=SPLIT_SEED,
        )
        kept.extend(positives)
        kept.extend(r for r in backgrounds if r["name"] in keep_names)
    return kept


def copy_or_resize_image(src: Path, dst: Path) -> str:
    """Copy image as-is, or downscale longest side to 1280. Returns action."""
    img = cv2.imread(str(src))
    if img is None:
        raise ValueError(f"failed to read image: {src}")
    h, w = img.shape[:2]
    long_side = max(h, w)
    if long_side <= MAX_LONG_SIDE:
        shutil.copy2(src, dst)
        return "copy"

    scale = MAX_LONG_SIDE / float(long_side)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    resized = cv2.resize(img, (new_w, new_h), interpolation=cv2.INTER_AREA)
    ok = cv2.imwrite(str(dst), resized, [int(cv2.IMWRITE_JPEG_QUALITY), JPEG_QUALITY])
    if not ok:
        raise ValueError(f"failed to write resized image: {dst}")
    return "resize"


def write_label_file(path: Path, boxes: list[tuple[int, float, float, float, float]]) -> None:
    lines = [
        f"{cls_id} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}"
        for cls_id, xc, yc, bw, bh in boxes
    ]
    path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="ascii")


def process_one(rec: dict, yolo_root: Path, skip_existing: bool) -> dict:
    """Write one image + label into the YOLO tree. Returns a stats row."""
    split = rec["split"]
    img_dst = yolo_root / "images" / split / rec["name"]
    lbl_dst = yolo_root / "labels" / split / f"{rec['stem']}.txt"
    img_dst.parent.mkdir(parents=True, exist_ok=True)
    lbl_dst.parent.mkdir(parents=True, exist_ok=True)

    skipped = False
    action = "skip"
    if skip_existing and img_dst.is_file() and lbl_dst.is_file():
        skipped = True
    else:
        action = copy_or_resize_image(rec["image_path"], img_dst)
        write_label_file(lbl_dst, rec["boxes"])

    n_pothole = sum(1 for b in rec["boxes"] if b[0] == 0)
    n_crack = sum(1 for b in rec["boxes"] if b[0] == 1)
    return {
        "split": split,
        "country": rec["country"],
        "name": rec["name"],
        "is_background": rec["is_background"],
        "pothole": n_pothole,
        "crack": n_crack,
        "skipped": skipped,
        "action": action,
    }


def write_yaml_files(yolo_root: Path) -> None:
    path_abs = str(yolo_root.resolve()).replace("\\", "/")
    names_block = "\n".join(f"  {k}: {v}" for k, v in CLASS_NAMES.items())

    rdd = (
        f"path: {path_abs}\n"
        f"train: images/train\n"
        f"val: images/val\n"
        f"test: images/test\n"
        f"names:\n{names_block}\n"
    )
    rdd_czech = (
        f"path: {path_abs}\n"
        f"train: images/train\n"
        f"val: images/test_czech\n"
        f"test: images/test_czech\n"
        f"names:\n{names_block}\n"
    )
    (yolo_root / "rdd.yaml").write_text(rdd, encoding="ascii")
    (yolo_root / "rdd_czech.yaml").write_text(rdd_czech, encoding="ascii")


def empty_stats() -> dict:
    return {"images": 0, "backgrounds": 0, "pothole": 0, "crack": 0}


def accumulate_stats(rows: list[dict]) -> dict:
    by_split: dict[str, dict] = {s: empty_stats() for s in SPLITS}
    by_country: dict[str, dict] = defaultdict(empty_stats)
    by_split_country: dict[str, dict[str, dict]] = defaultdict(
        lambda: defaultdict(empty_stats)
    )

    for row in rows:
        for bucket in (
            by_split[row["split"]],
            by_country[row["country"]],
            by_split_country[row["split"]][row["country"]],
        ):
            bucket["images"] += 1
            if row["is_background"]:
                bucket["backgrounds"] += 1
            bucket["pothole"] += row["pothole"]
            bucket["crack"] += row["crack"]

    return {
        "by_split": by_split,
        "by_country": dict(by_country),
        "by_split_country": {
            split: dict(countries) for split, countries in by_split_country.items()
        },
    }


def print_stats_table(stats: dict) -> None:
    header = (
        f"{'split':<12} {'country':<16} {'images':>8} {'bg':>8} "
        f"{'pothole':>8} {'crack':>8}"
    )
    print(header)
    print("-" * len(header))

    for split in SPLITS:
        countries = stats["by_split_country"].get(split, {})
        for country in sorted(countries):
            s = countries[country]
            print(
                f"{split:<12} {country:<16} {s['images']:>8} {s['backgrounds']:>8} "
                f"{s['pothole']:>8} {s['crack']:>8}"
            )
        total = stats["by_split"].get(split, empty_stats())
        print(
            f"{split:<12} {'TOTAL':<16} {total['images']:>8} {total['backgrounds']:>8} "
            f"{total['pothole']:>8} {total['crack']:>8}"
        )
        print("-" * len(header))

    print("by country (all splits):")
    for country in sorted(stats["by_country"]):
        s = stats["by_country"][country]
        print(
            f"{'all':<12} {country:<16} {s['images']:>8} {s['backgrounds']:>8} "
            f"{s['pothole']:>8} {s['crack']:>8}"
        )


def ensure_split_dirs(yolo_root: Path) -> None:
    for split in SPLITS:
        (yolo_root / "images" / split).mkdir(parents=True, exist_ok=True)
        (yolo_root / "labels" / split).mkdir(parents=True, exist_ok=True)


def prepare(
    rdd_root: Path = RDD_ROOT,
    yolo_root: Path = YOLO_ROOT,
    clean: bool = False,
    workers: int = COPY_WORKERS,
) -> dict:
    """Convert RDD2022 under rdd_root into a YOLO dataset at yolo_root."""
    if clean and yolo_root.exists():
        shutil.rmtree(yolo_root)
    yolo_root.mkdir(parents=True, exist_ok=True)
    ensure_split_dirs(yolo_root)

    records_by_country: dict[str, list[dict]] = {}
    for country in COUNTRIES_ALL:
        if country in EXCLUDED_COUNTRIES:
            continue
        print(f"parsing {country}...")
        records_by_country[country] = collect_country_records(rdd_root, country)

    assigned = assign_splits(records_by_country)
    kept = apply_background_cap(assigned)
    print(f"writing {len(kept)} images with {workers} workers...")

    skip_existing = not clean
    rows: list[dict] = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [
            pool.submit(process_one, rec, yolo_root, skip_existing) for rec in kept
        ]
        for i, fut in enumerate(as_completed(futures), 1):
            rows.append(fut.result())
            if i % 2000 == 0 or i == len(futures):
                print(f"  {i}/{len(futures)}")

    write_yaml_files(yolo_root)
    stats = accumulate_stats(rows)
    stats_path = yolo_root / "stats.json"
    stats_path.write_text(json.dumps(stats, indent=2) + "\n", encoding="ascii")
    print_stats_table(stats)
    print(f"wrote {stats_path}")
    return stats


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Convert RDD2022 to YOLO format")
    p.add_argument(
        "--rdd-root",
        type=Path,
        default=RDD_ROOT,
        help="path to RDD2022 root",
    )
    p.add_argument(
        "--yolo-root",
        type=Path,
        default=YOLO_ROOT,
        help="output YOLO dataset root",
    )
    p.add_argument(
        "--clean",
        action="store_true",
        help="delete existing YOLO output before writing",
    )
    p.add_argument(
        "--workers",
        type=int,
        default=COPY_WORKERS,
        help="ThreadPoolExecutor workers for copy/resize (default 8)",
    )
    return p.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> None:
    args = parse_args(argv)
    prepare(
        rdd_root=args.rdd_root,
        yolo_root=args.yolo_root,
        clean=args.clean,
        workers=args.workers,
    )


if __name__ == "__main__":
    main()
