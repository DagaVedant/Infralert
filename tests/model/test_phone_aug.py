"""Tests for phone_aug Albumentations monkeypatch."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "model" / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from phone_aug import install_phone_aug  # noqa: E402
from ultralytics.data.augment import Albumentations  # noqa: E402
from ultralytics.utils.instance import Instances  # noqa: E402


def _synthetic_labels():
    img = np.random.randint(0, 255, (640, 640, 3), dtype=np.uint8)
    # xywh normalized YOLO boxes
    bboxes = np.array(
        [
            [0.50, 0.50, 0.20, 0.20],
            [0.30, 0.40, 0.10, 0.15],
        ],
        dtype=np.float32,
    )
    cls = np.array([[0], [1]], dtype=np.float32)
    instances = Instances(
        bboxes=bboxes.copy(),
        segments=np.zeros((0, 1000, 2), dtype=np.float32),
        bbox_format="xywh",
        normalized=True,
    )
    return {"img": img, "cls": cls, "instances": instances}


def test_phone_aug_preserves_image_and_boxes():
    install_phone_aug()
    aug = Albumentations(p=1.0)
    assert aug.transform is not None

    labels = _synthetic_labels()
    out = aug(labels)

    img = out["img"]
    assert img.shape == (640, 640, 3)
    assert img.dtype == np.uint8

    boxes = out["instances"].bboxes
    assert boxes.shape == (2, 4)
    assert np.all(boxes >= 0.0)
    assert np.all(boxes <= 1.0)


def test_install_phone_aug_idempotent():
    install_phone_aug()
    first = Albumentations.__init__
    install_phone_aug()
    second = Albumentations.__init__
    assert first is second

    aug = Albumentations(p=1.0)
    assert aug.transform is not None
