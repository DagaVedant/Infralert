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


def uc3m_boxes(json_path: Path) -> tuple[int, int, list[tuple]]:
    """Plate boxes (class 1, normalised) from a UC3M-LP json, using each plate polygon's bounds."""
    j = json.loads(json_path.read_text(encoding="utf-8"))
    w, h = j["imageWidth"], j["imageHeight"]
    boxes = []
    for lp in j.get("lps", []):
        xs = [pt[0] for pt in lp["poly_coord"]]
        ys = [pt[1] for pt in lp["poly_coord"]]
        boxes.append((1, min(xs) / w, min(ys) / h, max(xs) / w, max(ys) / h))
    return w, h, boxes


def add_uc3m(root: Path, out: Path, max_side: int = 1920, val_count: int = 158, seed: int = 1) -> dict:
    """Add UC3M-LP plate photos: train split gives train and val, test split gives test.

    Photos are 5184x3888, so they are shrunk to max_side to keep disk and loading sane.
    Faces are not labelled in this set, so only plates are written.
    """
    import cv2

    train = sorted((root / "train").glob("*.jpg"))
    rng = random.Random(seed)
    rng.shuffle(train)
    groups = {"val": train[:val_count], "train": train[val_count:], "test": sorted((root / "test").glob("*.jpg"))}
    counts = {}
    for name, files in groups.items():
        (out / "images" / name).mkdir(parents=True, exist_ok=True)
        (out / "labels" / name).mkdir(parents=True, exist_ok=True)
        n = 0
        for f in files:
            jp = f.with_suffix(".json")
            if not jp.exists():
                continue
            _, _, boxes = uc3m_boxes(jp)
            img = cv2.imread(str(f))
            if img is None or not boxes:
                continue
            scale = max_side / max(img.shape[:2])
            if scale < 1:
                img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            cv2.imwrite(str(out / "images" / name / f"uc3m_{f.stem}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
            (out / "labels" / name / f"uc3m_{f.stem}.txt").write_text("\n".join(yolo_line(b) for b in boxes) + "\n")
            n += 1
        counts[name] = n
    return counts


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


def write_yaml(out: Path) -> None:
    (out / "blur.yaml").write_text(
        f"path: {out.as_posix()}\ntrain: images/train\nval: images/val\ntest: images/test\nnames:\n  0: face\n  1: plate\n",
        encoding="utf-8",
    )


def main() -> None:
    p = argparse.ArgumentParser(description="Build the face and plate set from Open Images")
    p.add_argument("--out", default=str(DEFAULT_OUT))
    p.add_argument("--total", type=int, default=sum(SPLITS.values()))
    p.add_argument("--workers", type=int, default=16)
    p.add_argument("--uc3m", default=None, help="folder with the extracted UC3M-LP set to merge in")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    import truststore

    truststore.inject_into_ssl()
    if args.uc3m and not args.dry_run:
        print("uc3m", add_uc3m(Path(args.uc3m), Path(args.out)))
        write_yaml(Path(args.out))
        return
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
    write_yaml(out)
    (out / "oi_stats.json").write_text(json.dumps({"splits": report, "download_failed": missing}, indent=1))
    print(f"downloaded {len(jobs) - missing} of {len(jobs)}")


if __name__ == "__main__":
    main()
