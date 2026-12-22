"""prepare_blur picks plate images first, splits without overlap and writes YOLO lines."""

import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "model" / "scripts"))

import prepare_blur as pb  # noqa: E402

HEAD = ["ImageID", "Source", "LabelName", "Confidence", "XMin", "XMax", "YMin", "YMax",
        "IsOccluded", "IsTruncated", "IsGroupOf", "IsDepiction", "IsInside"]


def write_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(HEAD)
        for iid, label, group, depiction in rows:
            w.writerow([iid, "x", label, 1, 0.1, 0.3, 0.2, 0.6, 0, 0, group, depiction, 0])


def test_read_boxes_drops_group_and_depiction_images(tmp_path):
    p = tmp_path / "a.csv"
    write_csv(p, [("a", "/m/0dzct", 0, 0), ("b", "/m/0dzct", 1, 0), ("c", "/m/01jfm_", 0, 1), ("d", "/m/0other", 0, 0)])
    assert list(pb.read_boxes(p, "test")) == ["a"]


def test_choose_prefers_plates_and_split_has_no_overlap():
    pool = {f"f{i}": {"source": "test", "boxes": [(0, 0, 0, 1, 1)]} for i in range(10)}
    pool["p1"] = {"source": "test", "boxes": [(1, 0, 0, 1, 1)]}
    chosen = pb.choose_images(pool, 3)
    assert "p1" in chosen and len(chosen) == 3
    s = pb.split_ids(chosen, {"train": 2, "val": 1})
    assert not set(s["train"]) & set(s["val"])


def test_yolo_line_is_centered():
    assert pb.yolo_line((1, 0.2, 0.2, 0.4, 0.6)) == "1 0.300000 0.400000 0.200000 0.400000"


def test_uc3m_boxes_use_polygon_bounds(tmp_path):
    j = tmp_path / "a.json"
    j.write_text('{"imageWidth":1000,"imageHeight":500,"lps":[{"poly_coord":[[100,50],[300,40],[310,90],[110,100]]}]}')
    w, h, boxes = pb.uc3m_boxes(j)
    assert (w, h) == (1000, 500)
    assert boxes == [(1, 0.1, 0.08, 0.31, 0.2)]
