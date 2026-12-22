"""Tests for the motion window classifier. Standard library only; synthetic windows."""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / "model" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import motion_classifier as mc  # noqa: E402


def test_rule_port_matches_shape_rules():
    hz = 60
    n = int(mc.WINDOW_S * hz)
    pothole = [0.0] * n
    pothole[20] = -1.0  # trough before peak
    pothole[30] = 0.8
    assert mc.rule_label(pothole, 30.0, hz) == "pothole"
    bump = [0.0] * n
    for i in range(26, 35):  # wide enough to pass the 0.08 s spike cut-off
        bump[i] = 0.8  # peak before trough
    bump[40] = -0.4
    assert mc.rule_label(bump, 30.0, hz) == "speed_bump"
    assert mc.rule_label(bump, 3.0, hz) == "none"  # below the speed gate


def test_dry_run_writes_nothing(tmp_path: Path, capsys):
    out = tmp_path / "report.json"
    assert mc.main(["--dry-run", "--out", str(out)]) is None
    assert not out.exists()
    text = capsys.readouterr().out
    assert "training data source: synthetic" in text
    assert "would write JSON report" in text


def test_pipeline_labels_source_and_beats_rule_detector(tmp_path: Path, capsys):
    out = tmp_path / "report.json"
    rep = mc.main(["--per-label", "80", "--seed", "2", "--out", str(out)])
    assert "synthetic" in rep["data_source"]
    assert rep["classifier"]["accuracy"] > rep["rule_detector"]["accuracy"]
    assert rep["rule_detector"]["per_label"]["rail_crossing"]["recall"] == 0.0
    assert rep["classifier"]["per_label"]["rail_crossing"]["recall"] > 0.5
    assert json.loads(out.read_text(encoding="ascii"))["data_source"].startswith("synthetic")
    assert "training data source: synthetic" in capsys.readouterr().out


def test_recorded_jsonl_is_read_and_labeled(tmp_path: Path):
    rng = random.Random(5)
    rows = [mc.make_window(lbl, rng) for lbl in mc.LABELS for _ in range(10)]
    data = tmp_path / "windows.jsonl"
    data.write_text(
        "\n".join(json.dumps({k: r[k] for k in ("label", "dev", "speed_kmh", "hz")}) for r in rows) + "\n",
        encoding="ascii",
    )
    rep = mc.main(["--data", str(data)])
    assert rep["data_source"].startswith("recorded JSONL file")
    assert rep["n_train"] + rep["n_test"] == len(rows)
