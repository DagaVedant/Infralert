[![CI](https://github.com/DagaVedant/President-SI-Challenge/actions/workflows/ci.yml/badge.svg)](https://github.com/DagaVedant/President-SI-Challenge/actions/workflows/ci.yml)

# Infralert

A phone on the dash finds potholes with its camera and motion sensors. A spot goes on the
town map only when more than one driver's phone agrees. Five clean passes mark it as
possibly fixed.

It is a web app with an Android build. Detection runs on the phone, and faces and license
plates in photos are blurred. It was made for the Presidential SI Challenge.

## How it works

1. The camera model (YOLO11s, trained on the public RDD2022 road damage data) looks for
   potholes and cracks.
2. The motion sensors record the shape of each jolt.
3. The server groups reports from the same spot and compares jolt shapes across drives.
4. A hazard becomes public only when enough separate drives agree.

## Run it

Needs Node 22 or newer.

```
npm install
cp .env.example .env.local
npm run dev
```

The map, reports and uploads need a Supabase project. Put its URL and anon key in
`.env.local`.

Tests:

```
npm test
npm run typecheck
python -m pytest tests/model
```

## Folders

| Folder | What is in it |
|---|---|
| `app/` | The web app |
| `android/` | The Android project (Capacitor) |
| `packages/core/` | Scoring and matching code |
| `supabase/` | Database and server functions |
| `model/` | Training scripts, models and test results |
| `scripts/` | Drive replay and simulations |
| `tests/` | Tests |

## What we measured

Camera model used in the app, on RDD2022 test images, confidence 0.4, one frame at a time:

| Potholes | Precision | Recall |
|---|---|---|
| US images | 100% | 19% |
| All countries | 85% | 27% |

It is rarely wrong but misses most potholes in a single frame, so one frame is never enough
to publish a hazard.

Face and plate blur, on 1,195 test images (hidden means at least 90% covered): 89% of faces
and 93% of plates. For small ones it is 67% and 72%.

## Limits

- Accuracy on real drives has not been measured.
- The motion classifier is trained on made-up data, and the camera plus motion comparison is
  a simulation.
- Some sample hazards and road colors on the map are not real. The app labels them.
- Small or distant faces and plates are often missed.

## Team

Vedant Daga, Advaith Katta, Isha Deshmukh, Vihaan Deshmukh
