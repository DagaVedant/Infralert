"""Build a face and licence plate YOLO set from Open Images V7 (and UC3M-LP plates).

Open Images photos come from the public validation and test sets, so no
1 GB train annotation file is needed. Faces are class 0 and plates class 1.
Images with a group box for either class are skipped, since a group box has
no single faces to learn from. Drawings and photos of photos are skipped.

Usage:
    python prepare_blur.py --dry-run            # count what would be used
    python prepare_blur.py --out model/data/blur

Standard library only, plus the OS certificate store through truststore.
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

MODEL_ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = MODEL_ROOT / "data" / "blur" / "raw"
DEFAULT_OUT = MODEL_ROOT / "data" / "blur"
OI_BASE = "https://storage.googleapis.com/openimages/"
OI_PHOTO = "https://open-images-dataset.s3.amazonaws.com/{split}/{image_id}.jpg"
LABELS = {"/m/0dzct": 0, "/m/01jfm_": 1}  # Human face, Vehicle registration plate
NAMES = {0: "face", 1: "plate"}
SPLITS = {"train": 6400, "val": 800, "test": 800}


def read_boxes(csv_path: Path, source: str) -> dict[str, dict]:
    """Return {image_id: {"source": source, "boxes": [(cls, xmin, ymin, xmax, ymax)]}}.

    Images with a group box or a depiction box for a wanted class are left out.
    """
    images: dict[str, dict] = {}
    bad: set[str] = set()
    with open(csv_path, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            cls = LABELS.get(r["LabelName"])
            if cls is None:
                continue
            iid = r["ImageID"]
            if r["IsGroupOf"] == "1" or r["IsDepiction"] == "1":
                bad.add(iid)
                continue
            entry = images.setdefault(iid, {"source": source, "boxes": []})
            entry["boxes"].append(
                (cls, float(r["XMin"]), float(r["YMin"]), float(r["XMax"]), float(r["YMax"]))
            )
    return {k: v for k, v in images.items() if k not in bad}


def choose_images(pool: dict[str, dict], total: int, seed: int = 1) -> list[str]:
    """Take every image with a plate first (plates are rare), then fill with face images."""
    rng = random.Random(seed)
    ids = sorted(pool)
    plate = [i for i in ids if any(b[0] == 1 for b in pool[i]["boxes"])]
    face = [i for i in ids if i not in set(plate)]
    rng.shuffle(plate)
    rng.shuffle(face)
    return (plate + face)[:total]


def split_ids(ids: list[str], sizes: dict[str, int] = SPLITS, seed: int = 1) -> dict[str, list[str]]:
    rng = random.Random(seed)
    ids = list(ids)
    rng.shuffle(ids)
    out: dict[str, list[str]] = {}
    start = 0
    for name, n in sizes.items():
        out[name] = ids[start : start + n]
        start += n
    return out


def yolo_line(box: tuple) -> str:
    cls, x0, y0, x1, y1 = box
    return f"{cls} {(x0 + x1) / 2:.6f} {(y0 + y1) / 2:.6f} {x1 - x0:.6f} {y1 - y0:.6f}"


def stats(pool: dict[str, dict], splits: dict[str, list[str]]) -> dict:
    out = {}
    for name, ids in splits.items():
        faces = sum(1 for i in ids for b in pool[i]["boxes"] if b[0] == 0)
        plates = sum(1 for i in ids for b in pool[i]["boxes"] if b[0] == 1)
        out[name] = {"images": len(ids), "faces": faces, "plates": plates}
    return out


def fetch(url: str, dest: Path) -> bool:
    if dest.exists() and dest.stat().st_size > 0:
        return True
    try:
        with urllib.request.urlopen(url, timeout=30) as r, open(dest, "wb") as f:
            f.write(r.read())
        return True
    except Exception:
        dest.unlink(missing_ok=True)
        return False


def ensure_csvs() -> dict[str, Path]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    files = {
        "validation": ("v5/validation-annotations-bbox.csv", "val_bbox.csv"),
        "test": ("v5/test-annotations-bbox.csv", "test_bbox.csv"),
    }
    out = {}
    for source, (rel, name) in files.items():
        path = RAW_DIR / name
        if not path.exists():
            urllib.request.urlretrieve(OI_BASE + rel, path)
        out[source] = path
    return out


def main() -> None:
    p = argparse.ArgumentParser(description="Build the face and plate set from Open Images")
    p.add_argument("--out", default=str(DEFAULT_OUT))
    p.add_argument("--total", type=int, default=sum(SPLITS.values()))
    p.add_argument("--workers", type=int, default=16)
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    import truststore

    truststore.inject_into_ssl()
    pool: dict[str, dict] = {}
    for source, path in ensure_csvs().items():
        pool.update(read_boxes(path, source))
    chosen = choose_images(pool, args.total)
    sizes = dict(zip(SPLITS, [round(args.total * n / sum(SPLITS.values())) for n in SPLITS.values()]))
    splits = split_ids(chosen, sizes)
    report = stats(pool, splits)
    print(json.dumps(report, indent=1))
    if args.dry_run:
        print("[dry-run] nothing downloaded")
        return

    out = Path(args.out)
    jobs = []
    for name, ids in splits.items():
        (out / "images" / name).mkdir(parents=True, exist_ok=True)
        (out / "labels" / name).mkdir(parents=True, exist_ok=True)
        for iid in ids:
            src = pool[iid]["source"]
            jobs.append((name, iid, OI_PHOTO.format(split=src, image_id=iid)))
    with ThreadPoolExecutor(args.workers) as ex:
        ok = list(ex.map(lambda j: fetch(j[2], out / "images" / j[0] / f"oi_{j[1]}.jpg"), jobs))
    missing = 0
    for (name, iid, _), good in zip(jobs, ok):
        if not good:
            missing += 1
            continue
        lines = "\n".join(yolo_line(b) for b in pool[iid]["boxes"])
        (out / "labels" / name / f"oi_{iid}.txt").write_text(lines + "\n", encoding="utf-8")
    (out / "oi_stats.json").write_text(json.dumps({"splits": report, "download_failed": missing}, indent=1))
    print(f"downloaded {len(jobs) - missing} of {len(jobs)}")


if __name__ == "__main__":
    main()
