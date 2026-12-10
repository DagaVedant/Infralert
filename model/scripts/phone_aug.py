"""Phone-through-windshield augmentations for RDD training (spec.md 9.1).

Monkeypatches ultralytics.data.augment.Albumentations so its default Compose
matches phone dashcam footage: motion blur, JPEG, brightness/contrast, slight
defocus, weak glare, rare grayscale.
"""

from __future__ import annotations

import albumentations as A
from ultralytics.data.augment import Albumentations

# Ultralytics builds Albumentations inside YOLODataset.build_transforms in the
# main process, before DataLoader workers spawn. On Windows (spawn), workers
# receive the already-built Compose via pickle and do not re-run __init__, so
# patching here before model.train() is enough; workers do not need this module.
_original_init = Albumentations.__init__
_installed = False


def build_phone_transforms() -> list:
    """Return the albumentations transform list for phone-like road imagery."""
    return [
        A.MotionBlur(blur_limit=(3, 9), p=0.25),
        A.ImageCompression(quality_range=(35, 90), p=0.3),
        A.RandomBrightnessContrast(p=0.3),
        # Light defocus; radius kept small to avoid wiping thin crack lines.
        A.Defocus(radius=(1, 3), alias_blur=(0.1, 0.3), p=0.1),
        A.RandomSunFlare(
            flare_roi=(0.0, 0.0, 1.0, 0.45),
            src_radius=120,
            num_flare_circles_range=(2, 5),
            p=0.05,
        ),
        A.ToGray(p=0.01),
    ]


def install_phone_aug() -> None:
    """Replace Albumentations default transforms with phone-like Compose.

    Idempotent: safe to call more than once. Passes a custom transform list into
    the stock __init__ so spatial/bbox handling and logging stay unchanged.
    """
    global _installed
    if _installed:
        return

    def _patched_init(self, p: float = 1.0, transforms=None, flip_idx=None) -> None:
        if transforms is None:
            transforms = build_phone_transforms()
        _original_init(self, p=p, transforms=transforms, flip_idx=flip_idx)

    Albumentations.__init__ = _patched_init
    _installed = True
