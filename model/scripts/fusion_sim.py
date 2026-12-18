"""Combined camera and motion confidence, evaluated on SIMULATED data only.

Nothing here is measured on real drives. Every number printed comes from the
generative model below, so the result only says how the fusion behaves under
these assumptions.

Generative model, per sample with label y in {0, 1} (1 = real hazard):
  s      = 2y - 1
  camera = SEP_CAM * s + e_cam
           plus LOOKALIKE_BOOST for a LOOKALIKE_P share of negatives
           (shadows, seams: the camera is confidently wrong)
  motion = SEP_MOTION * s + e_mot
           plus BUMP_BOOST for a BUMP_P share of negatives
           (speed bumps, rail joints: the accelerometer is wrong)
  e_cam, e_mot are standard normal with correlation RHO.

Fusion is a logistic regression on (camera, motion), fitted on one seed and
scored on other seeds. Comparison uses ROC AUC on held-out data.

Assumptions that drive the result: the two false-positive mechanisms are
independent of each other, and the errors are independent when RHO = 0.
RHO and SEP_MOTION are swept so the dependence on these is visible.

Stdlib only.
"""

from __future__ import annotations

import argparse
import math
import random

PRIOR = 0.3
SEP_CAM = 1.0
SEP_MOTION = 0.8
LOOKALIKE_P = 0.15
LOOKALIKE_BOOST = 1.5
BUMP_P = 0.10
BUMP_BOOST = 1.5
FIT_SEED = 1
TEST_SEEDS = (2, 3, 4, 5, 6)
SCENARIOS = (
    ("independent errors", 0.0, SEP_MOTION),
    ("errors corr 0.5", 0.5, SEP_MOTION),
    ("errors corr 0.9", 0.9, SEP_MOTION),
    ("motion uninformative", 0.0, 0.0),
)


def simulate(n: int, seed: int, rho: float = 0.0, sep_motion: float = SEP_MOTION):
    """Return a list of (label, camera, motion) tuples."""
    rng = random.Random(seed)
    cross = math.sqrt(1.0 - rho * rho)
    rows = []
    for _ in range(n):
        y = 1 if rng.random() < PRIOR else 0
        s = 1.0 if y else -1.0
        z1 = rng.gauss(0.0, 1.0)
        z2 = rng.gauss(0.0, 1.0)
        camera = SEP_CAM * s + z1
        motion = sep_motion * s + rho * z1 + cross * z2
        if y == 0 and rng.random() < LOOKALIKE_P:
            camera += LOOKALIKE_BOOST
        if y == 0 and rng.random() < BUMP_P:
            motion += BUMP_BOOST
        rows.append((y, camera, motion))
    return rows


def auc(labels, scores) -> float:
    """ROC AUC by the rank-sum (Mann-Whitney) form, with ties averaged."""
    pairs = sorted(zip(scores, labels))
    n_pos = sum(labels)
    n_neg = len(labels) - n_pos
    rank_sum = 0.0
    i = 0
    while i < len(pairs):
        j = i
        while j + 1 < len(pairs) and pairs[j + 1][0] == pairs[i][0]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        rank_sum += avg_rank * sum(1 for k in range(i, j + 1) if pairs[k][1] == 1)
        i = j + 1
    return (rank_sum - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)


def _solve3(a, b):
    """Solve a 3x3 linear system by Gaussian elimination with partial pivoting."""
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(3):
        pivot = max(range(col, 3), key=lambda r: abs(m[r][col]))
        m[col], m[pivot] = m[pivot], m[col]
        for r in range(col + 1, 3):
            f = m[r][col] / m[col][col]
            for c in range(col, 4):
                m[r][c] -= f * m[col][c]
    x = [0.0, 0.0, 0.0]
    for r in (2, 1, 0):
        x[r] = (m[r][3] - sum(m[r][c] * x[c] for c in range(r + 1, 3))) / m[r][r]
    return x


def fit_logistic(rows, iterations: int = 25, ridge: float = 1e-6):
    """Newton-Raphson fit of p(y=1) = sigmoid(w0 + w1 camera + w2 motion)."""
    w = [0.0, 0.0, 0.0]
    for _ in range(iterations):
        grad = [0.0, 0.0, 0.0]
        hess = [[0.0] * 3 for _ in range(3)]
        for y, camera, motion in rows:
            x = (1.0, camera, motion)
            z = w[0] + w[1] * camera + w[2] * motion
            p = 1.0 / (1.0 + math.exp(-max(-50.0, min(50.0, z))))
            for i in range(3):
                grad[i] += (y - p) * x[i]
                for j in range(3):
                    hess[i][j] += p * (1.0 - p) * x[i] * x[j]
        for i in range(3):
            hess[i][i] += ridge
        step = _solve3(hess, grad)
        w = [w[i] + step[i] for i in range(3)]
    return w


def evaluate(scenario_rho: float, sep_motion: float, n_fit: int, n_test: int):
    fit_rows = simulate(n_fit, FIT_SEED, scenario_rho, sep_motion)
    w = fit_logistic(fit_rows)
    results = []
    for seed in TEST_SEEDS:
        rows = simulate(n_test, seed, scenario_rho, sep_motion)
        labels = [y for y, _, _ in rows]
        cam = auc(labels, [c for _, c, _ in rows])
        mot = auc(labels, [m for _, _, m in rows])
        fused = auc(labels, [w[0] + w[1] * c + w[2] * m for _, c, m in rows])
        results.append((cam, mot, fused))
    return w, results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SIMULATED camera + motion fusion check")
    parser.add_argument("--n-fit", type=int, default=20000)
    parser.add_argument("--n-test", type=int, default=20000)
    args = parser.parse_args(argv)
    print("SIMULATED DATA ONLY. Not measured on real drives.")
    print(f"fit seed {FIT_SEED}, test seeds {list(TEST_SEEDS)}, n_fit {args.n_fit}, n_test {args.n_test}")
    print("AUC on held-out simulated data, mean over test seeds (min margin over best single signal)")
    print(f"{'scenario':<22}{'camera':>8}{'motion':>8}{'fused':>8}{'margin':>9}{'wins':>7}  weights (b, cam, mot)")
    for name, rho, sep in SCENARIOS:
        w, results = evaluate(rho, sep, args.n_fit, args.n_test)
        cam = sum(r[0] for r in results) / len(results)
        mot = sum(r[1] for r in results) / len(results)
        fused = sum(r[2] for r in results) / len(results)
        margins = [r[2] - max(r[0], r[1]) for r in results]
        wins = sum(1 for m in margins if m > 0)
        print(
            f"{name:<22}{cam:8.4f}{mot:8.4f}{fused:8.4f}{min(margins):+9.4f}{wins:>4}/{len(results)}"
            f"  ({w[0]:.2f}, {w[1]:.2f}, {w[2]:.2f})"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
