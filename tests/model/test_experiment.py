"""Tests for the experiment pipeline (dry run and promote/keep decision).

Pure stdlib: no ultralytics or torch required.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "model" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import experiment  # noqa: E402


def _metrics(recall: float) -> dict:
    """Shape mirrors evaluate.py's metrics.json payload."""
    return {
        "weights": "fake.pt",
        "imgsz": 960,
        "conf_op": 0.4,
        "splits": {
            "random_test": {
                "overall": {"mAP50": 0.5, "mAP50-95": 0.25, "precision": 0.9, "recall": recall},
                "per_class": {},
            },
            "czech_test": {
                "overall": {"mAP50": 0.2, "mAP50-95": 0.1, "precision": 0.5, "recall": 0.1},
                "per_class": {},
            },
        },
    }


def _write_report(path: Path, recall: float) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(_metrics(recall)), encoding="utf-8")


def test_dry_run_prints_three_commands_and_runs_nothing(capsys, monkeypatch):
    def _fail(*args, **kwargs):
        raise AssertionError("dry run must not execute subprocesses")

    monkeypatch.setattr(experiment.subprocess, "run", _fail)

    experiment.main(["--dry-run"])

    out = capsys.readouterr().out
    assert "train.py" in out
    assert "evaluate.py" in out
    assert "export_onnx.py" in out
    assert out.count("[dry-run]") == 4  # three commands + conditional-export note
    # Real argument names and defaults.
    assert "--imgsz 960" in out
    assert "--weights" in out
    assert "best.pt" in out
    assert "--out" in out


def test_us_recall_reads_real_field_names(tmp_path):
    metrics = _metrics(0.42)
    assert experiment.us_recall(metrics) == 0.42

    report = tmp_path / "metrics.json"
    _write_report(report, 0.13)
    assert experiment.load_recall(report) == 0.13


def test_us_data_yaml_is_written_only_when_missing(tmp_path):
    (tmp_path / "us_test.txt").write_text("a.jpg", encoding="utf-8")
    data = tmp_path / "rdd_us.yaml"
    experiment.ensure_us_data(data)
    assert "test: us_test.txt" in data.read_text(encoding="utf-8")
    data.write_text("mine", encoding="utf-8")
    experiment.ensure_us_data(data)
    assert data.read_text(encoding="utf-8") == "mine"


@pytest.mark.parametrize(
    ("current", "new", "promote"),
    [
        (0.30, 0.31, True),  # strictly higher -> promote
        (0.30, 0.30, False),  # equal -> keep
        (0.30, 0.29, False),  # lower -> keep
    ],
)
def test_promote_or_keep(tmp_path, capsys, monkeypatch, current, new, promote):
    current_report = tmp_path / "current" / "metrics.json"
    _write_report(current_report, current)

    commands: list[list[str]] = []

    def _fake_run_step(cmd):
        commands.append(cmd)
        # When the fake eval finishes, write its metrics.json where experiment expects it.
        if Path(cmd[0]).name == "evaluate.py":
            out_dir = Path(cmd[cmd.index("--out") + 1])
            _write_report(out_dir / "metrics.json", new)

    monkeypatch.setattr(experiment, "run_step", _fake_run_step)
    monkeypatch.setattr(experiment, "REPORTS_DIR", tmp_path / "reports")
    monkeypatch.setattr(experiment, "ensure_us_data", lambda path: None)

    experiment.main(["--current-report", str(current_report), "--name", "test_run"])

    out = capsys.readouterr().out
    names = [Path(c[0]).name for c in commands]
    if promote:
        assert names == ["train.py", "evaluate.py", "export_onnx.py"]
        assert "exporting" in out
        export = commands[-1]
        assert Path(export[export.index("--out") + 1]).parts[-3:] == ("runs", "test_run", "export")
    else:
        assert names == ["train.py", "evaluate.py"]
        assert "Keeping current model" in out

    # Export (when run) targets the new best.pt weights.
    if promote:
        weights_arg = commands[-1][commands[-1].index("--weights") + 1]
        assert "test_run" in weights_arg and weights_arg.endswith("best.pt")

def test_promote_refuses_another_input_size():
    with pytest.raises(SystemExit, match="Refusing to promote"):
        experiment.main(["--promote", "--dry-run"])


def test_shipped_model_size_matches_the_app():
    meta = json.loads((experiment.MODEL_DIR / "artifacts" / "model_meta.json").read_text(encoding="utf-8"))
    assert meta["imgsz"] == experiment.app_model_size()
