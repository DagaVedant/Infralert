"""sweep_pr reads precision and recall off the confidence curves at each step."""

import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "model" / "scripts"))

from evaluate import sweep_pr  # noqa: E402


def fake_metrics():
    px = np.linspace(0, 1, 1000)
    box = SimpleNamespace(
        px=px,
        p_curve=np.stack([px, np.full_like(px, 0.5)]),  # precision rises with conf
        r_curve=np.stack([1 - px, np.full_like(px, 0.2)]),  # recall falls with conf
        ap_class_index=[0, 1],
    )
    return SimpleNamespace(box=box)


def test_sweep_follows_the_curves():
    rows = sweep_pr(fake_metrics(), {0: "pothole", 1: "crack"}, confs=(0.2, 0.6))
    assert [r["conf"] for r in rows] == [0.2, 0.6]
    assert abs(rows[0]["per_class"]["pothole"]["precision"] - 0.2) < 0.01
    assert abs(rows[1]["per_class"]["pothole"]["recall"] - 0.4) < 0.01
    assert rows[0]["per_class"]["crack"]["precision"] == 0.5
