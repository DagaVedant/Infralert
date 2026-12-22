"""Tests for the damage grading pipeline. Uses tiny synthetic RDD-style fixtures.

No real data, no GPU; runs with the venv's cv2 and numpy.
"""

from __future__ import annotations

import sys
from pathlib import Path

import cv2
import numpy as np

SCRIPTS = Path(__file__).resolve().parents[2] / "model" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import damage_grading as dg  # noqa: E402

# Ten Japan images: i%4 == 0 pothole (+ a D43 to be dropped), 1 alligator,
# 2 longitudinal + transverse cracks, 3 only a Repair label (background).
LABELS = {0: ["D40", "D43"], 1: ["D20"], 2: ["D00", "D10"], 3: ["Repair"]}


def _write_fixture(root: Path) -> None:
    img_dir = root / "Japan" / "train" / "images"
    xml_dir = root / "Japan" / "train" / "annotations" / "xmls"
    img_dir.mkdir(parents=True)
    xml_dir.mkdir(parents=True)
    for i in range(10):
        stem = f"Japan_{i:06d}"
        img = np.full((80, 100, 3), 90, dtype=np.uint8)
        assert cv2.imwrite(str(img_dir / f"{stem}.jpg"), img)
        objs = "".join(
            f"<object><name>{name}</name><bndbox><xmin>10</xmin><ymin>10</ymin>"
            f"<xmax>40</xmax><ymax>30</ymax></bndbox></object>"
            for name in LABELS[i % 4]
        )
        xml = (
            f"<annotation><size><width>100</width><height>80</height><depth>3</depth></size>"
            f"{objs}</annotation>"
        )
        (xml_dir / f"{stem}.xml").write_text(xml, encoding="ascii")


def test_grade_map_keeps_three_classes_and_drops_rest():
    assert dg.grade_class("D40") == 0
    assert dg.grade_class("D20") == 1
    assert dg.grade_class("D00") == 2
    assert dg.grade_class("D10") == 2
    assert dg.grade_class("D43") is None
    assert dg.grade_class("Repair") is None


def test_plan_counts_boxes_per_class(tmp_path: Path):
    _write_fixture(tmp_path)
    stats = dg.summarize(dg.plan(tmp_path, ("Japan",)))
    totals = {name: 0 for name in dg.GRADE_NAMES.values()}
    for split in stats.values():
        for name, n in split["boxes"].items():
            totals[name] += n
    # 3 pothole images, 3 alligator, 2 images x 2 line-crack boxes; D43 dropped.
    assert totals == {"pothole": 3, "alligator_crack": 3, "line_crack": 4}


def test_dry_run_prints_per_class_and_writes_nothing(tmp_path: Path, capsys):
    _write_fixture(tmp_path)
    out = tmp_path / "out"
    dg.main(["--rdd-root", str(tmp_path), "--countries", "Japan", "--out", str(out), "--dry-run"])
    text = capsys.readouterr().out
    assert not out.exists()
    for name in ("pothole", "alligator_crack", "line_crack"):
        assert name in text
    assert "D43" in text and "unmapped" in text
    assert "[dry-run] nothing written" in text


def test_build_writes_three_class_yaml_and_labels(tmp_path: Path):
    _write_fixture(tmp_path)
    out = tmp_path / "out"
    dg.build(tmp_path, out, ("Japan",), workers=2, clean=True)
    yaml_text = (out / "rdd_grading.yaml").read_text(encoding="ascii")
    assert "  2: line_crack" in yaml_text
    label_files = list((out / "labels").rglob("*.txt"))
    class_ids = {
        line.split()[0]
        for f in label_files
        for line in f.read_text(encoding="ascii").splitlines()
        if line.strip()
    }
    assert class_ids == {"0", "1", "2"}
