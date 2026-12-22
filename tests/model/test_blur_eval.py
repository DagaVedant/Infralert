"""Tiling covers the image, NMS merges duplicates and scoring splits recall by size."""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "model" / "scripts"))

import blur_eval as be  # noqa: E402


def test_tiles_cover_the_image_and_overlap():
    tiles = be.tile_boxes(1000, 800, 2)
    assert len(tiles) == 4
    assert min(t[0] for t in tiles) == 0 and max(t[2] for t in tiles) == 1000
    assert min(t[1] for t in tiles) == 0 and max(t[3] for t in tiles) == 800
    assert tiles[1][0] < tiles[0][2]  # neighbours overlap


def test_nms_keeps_the_stronger_duplicate():
    d = np.array([[0, 0, 10, 10, 0.9, 0], [1, 1, 10, 10, 0.5, 0], [50, 50, 60, 60, 0.7, 1]])
    out = be.nms(d)
    assert len(out) == 2 and out[0, 4] == 0.9


def test_score_splits_recall_by_size():
    gts = np.array([[0, 0, 10, 10, 0], [100, 100, 600, 600, 0]], dtype=float)  # small and large in 1000 px
    dets = np.array([[100, 100, 600, 600, 0.9, 0]])
    s = be.score([(dets, gts, 1000, 1000)])
    assert s["face"]["recall"]["small"] == 0.0 and s["face"]["recall"]["large"] == 1.0
    assert s["face"]["precision"] == 1.0
