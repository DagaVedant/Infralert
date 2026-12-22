"""Tests for the simulated pothole progression pipeline. Standard library only."""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / "model" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import pothole_progression as pp  # noqa: E402


def test_dry_run_is_tagged_and_writes_nothing(tmp_path: Path, capsys):
    out = tmp_path / "report.json"
    assert pp.main(["--dry-run", "--out", str(out)]) is None
    assert not out.exists()
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert lines and all(line.startswith(pp.TAG) for line in lines)
    assert any("generator only" in line for line in lines)


def test_run_recovers_signs_and_is_labeled_simulated(tmp_path: Path, capsys):
    out = tmp_path / "report.json"
    rep = pp.main(["--n", "1500", "--seed", "3", "--out", str(out)])
    assert rep["simulated"] is True and rep["data"] == "simulated"
    assert 0.1 < rep["positive_rate_test"] < 0.9
    coef = rep["coef_standardized"]
    assert coef["age_days"] > 0 and coef["log_daily_traffic"] > 0 and coef["freeze_thaw_cycles"] > 0
    assert rep["auc_model"] > 0.7
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert all(line.startswith(pp.TAG) for line in lines)
    assert out.exists()


def test_auc_and_top_precision_on_known_scores():
    assert pp.auc([0.9, 0.8, 0.1, 0.2], [1, 1, 0, 0]) == 1.0
    assert pp.auc([0.1, 0.2, 0.9, 0.8], [1, 1, 0, 0]) == 0.0
    assert pp.top_precision([0.9, 0.1, 0.8, 0.2], [1, 0, 1, 0], frac=0.5) == 1.0
