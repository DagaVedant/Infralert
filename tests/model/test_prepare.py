"""Unit tests for RDD -> YOLO preparation helpers."""

from __future__ import annotations

import sys
from pathlib import Path

import cv2
import numpy as np
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "model" / "scripts"
sys.path.insert(0, str(SCRIPTS))

from prepare_rdd import (  # noqa: E402
    apply_background_cap,
    assign_splits,
    map_class,
    parse_voc_xml,
    split_image_names,
    voc_box_to_yolo,
)


def _write_jpg(path: Path, w: int = 100, h: int = 80) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = np.zeros((h, w, 3), dtype=np.uint8)
    img[:] = (40, 80, 120)
    assert cv2.imwrite(str(path), img)


def _write_xml(
    path: Path,
    filename: str,
    objects: list[tuple[str, int, int, int, int]],
    width: int | None = 100,
    height: int | None = 80,
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    size_block = ""
    if width is not None and height is not None:
        size_block = (
            f"  <size>\n"
            f"    <width>{width}</width>\n"
            f"    <height>{height}</height>\n"
            f"    <depth>3</depth>\n"
            f"  </size>\n"
        )
    obj_blocks = []
    for name, xmin, ymin, xmax, ymax in objects:
        obj_blocks.append(
            "  <object>\n"
            f"    <name>{name}</name>\n"
            "    <bndbox>\n"
            f"      <xmin>{xmin}</xmin>\n"
            f"      <ymin>{ymin}</ymin>\n"
            f"      <xmax>{xmax}</xmax>\n"
            f"      <ymax>{ymax}</ymax>\n"
            "    </bndbox>\n"
            "  </object>\n"
        )
    xml = (
        "<annotation>\n"
        f"  <filename>{filename}</filename>\n"
        f"{size_block}"
        f"{''.join(obj_blocks)}"
        "</annotation>\n"
    )
    path.write_text(xml, encoding="ascii")


def test_map_class_kept_and_dropped():
    assert map_class("D40") == 0
    assert map_class("D00") == 1
    assert map_class("D10") == 1
    assert map_class("D20") == 1
    assert map_class("D43") is None
    assert map_class("Repair") is None
    assert map_class("D44") is None
    assert map_class("Block crack") is None


def test_voc_box_clipping_and_tiny_drop():
    # Box past the right/bottom edge is clipped, still large enough.
    box = voc_box_to_yolo(90, 70, 120, 100, img_w=100, img_h=80)
    assert box is not None
    xc, yc, bw, bh = box
    assert xc == pytest.approx((90 + 100) / 2 / 100)
    assert yc == pytest.approx((70 + 80) / 2 / 80)
    assert bw == pytest.approx(10 / 100)
    assert bh == pytest.approx(10 / 80)

    # Tiny after clipping (< 4 px) is dropped.
    assert voc_box_to_yolo(98, 78, 110, 90, img_w=100, img_h=80) is None
    assert voc_box_to_yolo(10, 10, 12, 20, img_w=100, img_h=80) is None


def test_parse_voc_xml_size_fallback(tmp_path: Path):
    img_path = tmp_path / "Japan_000001.jpg"
    xml_path = tmp_path / "Japan_000001.xml"
    _write_jpg(img_path, w=64, h=48)
    # size missing entirely -> fall back to image dimensions
    _write_xml(
        xml_path,
        filename="Japan_000001.jpg",
        objects=[("D40", 4, 4, 20, 20)],
        width=None,
        height=None,
    )
    width, height, boxes = parse_voc_xml(xml_path, img_path)
    assert width == 64
    assert height == 48
    assert len(boxes) == 1
    assert boxes[0][0] == 0

    # size present but zero -> same fallback
    xml_zero = tmp_path / "Japan_000002.xml"
    img2 = tmp_path / "Japan_000002.jpg"
    _write_jpg(img2, w=50, h=40)
    _write_xml(
        xml_zero,
        filename="Japan_000002.jpg",
        objects=[("D00", 0, 0, 10, 10)],
        width=0,
        height=0,
    )
    w2, h2, boxes2 = parse_voc_xml(xml_zero, img2)
    assert w2 == 50
    assert h2 == 40
    assert boxes2[0][0] == 1


def test_parse_drops_unmapped_and_keeps_mapped(tmp_path: Path):
    img_path = tmp_path / "India_000010.jpg"
    xml_path = tmp_path / "India_000010.xml"
    _write_jpg(img_path)
    _write_xml(
        xml_path,
        filename="India_000010.jpg",
        objects=[
            ("D40", 10, 10, 30, 30),
            ("D43", 40, 40, 60, 60),
            ("Repair", 5, 5, 25, 25),
            ("D10", 50, 10, 70, 30),
        ],
    )
    _w, _h, boxes = parse_voc_xml(xml_path, img_path)
    classes = sorted(b[0] for b in boxes)
    assert classes == [0, 1]


def test_split_determinism_and_czech_holdout():
    names = [f"Japan_{i:06d}.jpg" for i in range(20)]
    a = split_image_names(names, seed=42)
    b = split_image_names(names, seed=42)
    assert a == b
    assert set(a["train"]) | set(a["val"]) | set(a["test"]) == set(names)
    assert len(a["train"]) == 16  # int(0.8 * 20)
    assert len(a["val"]) == 2
    assert len(a["test"]) == 2

    records_by_country = {
        "Japan": [
            {
                "country": "Japan",
                "name": n,
                "stem": n[:-4],
                "boxes": [(0, 0.5, 0.5, 0.1, 0.1)],
                "is_background": False,
            }
            for n in names
        ],
        "Czech": [
            {
                "country": "Czech",
                "name": f"Czech_{i:06d}.jpg",
                "stem": f"Czech_{i:06d}",
                "boxes": [(1, 0.5, 0.5, 0.1, 0.1)],
                "is_background": False,
            }
            for i in range(5)
        ],
        "China_Drone": [
            {
                "country": "China_Drone",
                "name": "China_Drone_000000.jpg",
                "stem": "China_Drone_000000",
                "boxes": [],
                "is_background": True,
            }
        ],
    }
    assigned = assign_splits(records_by_country)
    again = assign_splits(records_by_country)
    assert [(r["name"], r["split"]) for r in assigned] == [
        (r["name"], r["split"]) for r in again
    ]

    czech_splits = {r["split"] for r in assigned if r["country"] == "Czech"}
    assert czech_splits == {"test_czech"}
    non_czech = [r for r in assigned if r["country"] != "Czech"]
    assert all(r["split"] != "test_czech" for r in non_czech)
    assert all(r["country"] != "China_Drone" for r in assigned)


def test_background_cap_is_share_of_final_split() -> None:
    recs = [{"name": f"p{i}", "split": "train", "is_background": False} for i in range(85)]
    recs += [{"name": f"b{i}", "split": "train", "is_background": True} for i in range(100)]
    kept = apply_background_cap(recs)
    bg = sum(r["is_background"] for r in kept)
    assert bg == 15 and bg / len(kept) <= 0.15
