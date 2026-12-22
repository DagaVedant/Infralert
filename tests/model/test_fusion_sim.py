"""Tests for the simulated camera + motion fusion script. Stdlib only."""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "model" / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import fusion_sim  # noqa: E402


def test_auc_known_values():
    assert fusion_sim.auc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9]) == 1.0
    assert fusion_sim.auc([0, 0, 1, 1], [0.9, 0.8, 0.2, 0.1]) == 0.0
    assert fusion_sim.auc([0, 1, 0, 1], [0.5, 0.5, 0.5, 0.5]) == 0.5


def test_simulation_is_reproducible_by_seed():
    a = fusion_sim.simulate(200, seed=7)
    b = fusion_sim.simulate(200, seed=7)
    c = fusion_sim.simulate(200, seed=8)
    assert a == b
    assert a != c


def test_logistic_fit_weights_the_informative_signal():
    # motion carries no signal here, so its weight should be near zero
    rows = fusion_sim.simulate(4000, seed=11, sep_motion=0.0)
    _, w_cam, w_mot = fusion_sim.fit_logistic(rows)
    assert w_cam > 0.5
    assert abs(w_mot) < 0.2


def test_fused_beats_both_signals_under_independent_errors():
    # fixed seeds: a regression check on the simulated comparison, not a real-world claim
    _, results = fusion_sim.evaluate(scenario_rho=0.0, sep_motion=fusion_sim.SEP_MOTION, n_fit=4000, n_test=4000)
    for cam, mot, fused in results:
        assert fused > max(cam, mot)
