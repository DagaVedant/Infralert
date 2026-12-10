# Infralert (phone-only) -- Spec

Presidential AI Challenge, Trailblazer track.

This is a ground-up rebuild of the RoadWatch idea as an installable PWA. The phone
is the only sensor: its camera, accelerometer, gyroscope and GPS replace the
reference project's Raspberry Pi / Bluetooth dashcam. The IMU pipeline,
clustering, "possibly fixed" logic, hazard-ahead alerts, multi-vehicle
simulator and replay tuning workflow are ported from the team's own **Bus
Pothole Detector** project (`Desktop\Bus`). Section 20 maps each borrowed piece
to its source file.

Native iOS is a later follow-up and not part of this build.

---

## 1. Pitch

A phone in a dash mount watches the road with an on-device vision model and
feels it with its accelerometer and gyroscope. Each jolt is classified by
shape: pothole (drop then rebound), speed bump (rise then drop) or spike (rock
or debris). Pothole-shaped jolts are matched against other drivers' jolts at
the same spot with dynamic time warping. A hazard goes public only when a
weighted score shows both that the AI saw it and that several independent
trips felt the same pothole shape. Once a hazard is confirmed, drivers get a
spoken warning as they approach it. When enough trips pass over it with no
jolt, it is flagged as possibly fixed. The map verifies itself and cleans
itself up.

## 2. Goals and success criteria

1. A hazard that several independent trips detect shows up on the map as **one**
   confirmed hazard with a severity level, not as a cloud of duplicate pins.
2. A single rock, debris strike, speed bump, rail crossing or manhole cover
   never becomes a confirmed pothole.
3. A repaired pothole goes from "confirmed" to "possibly fixed" on its own,
   after enough clean passes.
4. A driver never has to touch the phone while moving. Warnings are spoken.
5. Each AI claim in the write-up is backed by a number from recorded runs:
   model mAP, on-device latency, detector hit and miss counts on labeled
   recordings, and battery drain.
6. The judging demo is reproducible: replay runs and the seeded simulator give
   the same result every time.

## 3. Decisions log

| Topic | Decision | Source |
|---|---|---|
| Platform | PWA: React + Vite + vite-plugin-pwa. Native iOS later | interview |
| AI showcase | Camera detection + IMU shape detection, fused into a weighted score | interview |
| Vision model | Small YOLO (v8n/v11n class) fine-tuned on RDD2022 on a team GPU, exported to ONNX, run with ONNX Runtime Web | interview |
| Vision classes | `pothole`, `crack`. Other categories are manual-report only | interview |
| IMU detector | Port of the Bus detector: gravity projection, speed-scaled threshold, shape classes pothole/bump/spike, speed-normalized severity | Bus |
| Backend | Supabase: Postgres + PostGIS, anonymous auth, Storage, Edge Functions | interview |
| Identity | Supabase anonymous sign-in; one device = one contributor | interview |
| Agency side | None. Community map plus open CSV/GeoJSON export. Never claims a report was filed with an agency | interview + Bus |
| Driving | Phone mounted, screen on (Wake Lock), no touch while moving, review after parking | interview |
| Confirmation | Weighted score with gates: a model detection AND pothole-shaped hits from distinct devices and trips | interview + Bus |
| Matching | Radius + heading + DTW on speed-normalized waveforms; distinct trips, not raw hits | interview + Bus |
| Twin clusters | Merged automatically when GPS drift splits one hazard into two | Bus |
| Expiry / fixed | Candidates expire after 30 days; 5 clean passes give "possibly fixed" | Bus |
| Speed bumps etc. | Rejected by shape; repeated bump-shaped spots and community votes create feature zones | Bus |
| Alerts | Spoken hazard-ahead alert: 100 m range, +-30 deg cone, same side of road, re-arms after 200 m | Bus |
| Unconfirmed hazards | Hidden from others; the contributor sees their own as "pending" | interview |
| Upload | Event snippets + one blurred photo per event + "pass" records. Never a continuous track | interview + Bus (adapted) |
| Crowd demo | Separate screen running a seeded multi-vehicle simulator on real routes through the production scoring code | interview + Bus |
| Validation | Replay mode, recorder mode with marks, parameter sweeps, bench mode. No live test drives | interview + Bus |
| Manual reports | Full flow from the original spec (section 12) | interview |
| Cut list | None. The team commits to full scope | interview |
| Team | 2 people: (A) backend, (B) model + frontend | interview |
| Deliverables | Demo video, live PWA link, written report/slides, public GitHub repository | interview |
| Deadline | Not fixed here; about 4 weeks | interview |

## 4. Out of scope

- Agency delivery, agency dashboards, automatic 311/Open311 submission, status
  sync with any city. (CSV/GeoJSON export is in scope; a person can choose to
  send that file to their city.)
- Emergency calls of any kind.
- Push notifications to users who are not in drive mode.
- Background or screen-off capture. iOS suspends PWAs, so capture pauses and
  the app says so.
- Continuous trip upload, continuous video upload, public reporter identity.
- Real multi-user confirmation in the judging demo. The crowd comes from the
  simulator (section 15).
- External hardware: the ESP32, MPU6050, NEO-6M and the Bus carrier PCB are not
  used.

## 5. Users and situations

| User | Situation | What they need |
|---|---|---|
| Driver | Phone mounted, driving | Zero touch, a calm spoken warning before confirmed hazards, and a reliable "paused" message if capture stops |
| Driver, after parking | Parked, trip over | A quick review of the trip's events: watch the clip, keep or discard, upload |
| Passenger / tester | Holding the phone or recording a run | Recorder mode with marks, to label what was hit |
| Community reporter | On foot or parked | A manual report flow that works without the camera, offline |
| Map viewer | Anywhere | Confirmed hazards on a map and in an accessible list, with severity and status explained, plus a data export |
| Team moderator | Team members only | Undo a wrong dismissal or feature zone, and remove abuse |

---

## 6. System architecture

```
+------------------------------- Phone (PWA) --------------------------------+
|                                                                            |
|  camera --> frame sampler (2-5 fps) --> YOLO (ORT Web: WebGPU, else WASM)  |
|                                              |                             |
|  DeviceMotion (~60 Hz) --> gravity est. --> IMU detector --+               |
|  Geolocation (1 Hz+) ----> speed, heading, distance -------+               |
|                                                            v               |
|  rolling video buffer (memory, ~6 s) ------------> event builder           |
|                                                            |               |
|  confirmed-hazard cache --> ahead check --> speech alert   |               |
|            |                                               v               |
|            +--> pass tracker -----------------> IndexedDB outbox           |
|                                                 (events, passes, drafts)   |
+------------------------------------------------------------|---------------+
                                                             | sync
                                                             v
+--------------------------------- Supabase ---------------------------------+
|  Edge Function `ingest`: validate -> rate limit -> idempotency ->          |
|     cluster -> merge twins -> recompute score/status (shared TS core)      |
|  Postgres + PostGIS: devices, trips, events, hazards, passes,              |
|     feature_zones, votes, manual_reports                                   |
|  Storage `photos` (private, signed URLs)                                   |
|  Edge Function `export` (CSV / GeoJSON)                                    |
|  Scheduled job `housekeeping`: expiry, possibly-fixed, archive             |
+----------------------------------------------------------------------------+
                                                             |
                       map / list / detail / export  <-------+
```

### 6.1 Shared core (`packages/core`)

All decision logic lives in one TypeScript package that runs, unchanged, in the
PWA, in the Supabase Edge Functions (Deno), in the replay CLI (Node) and in the
simulator. This replaces Bus's C++/Python pair and its parity script with a
single implementation. A one-time golden test checks the TS port against Bus's
`tools/replay/detector.py` (section 18.2).

| Module | Contents | Bus origin |
|---|---|---|
| `detector.ts` | Streaming IMU detector, shape and severity | `detector.h`, `detector.py` |
| `gravity.ts` | Gravity estimate, stop recalibration, mount-shift detection | `bus.ino` calibration |
| `dtw.ts` | Speed-to-distance resampling, z-normalization, banded DTW, similarity | new |
| `cluster.ts` | Attach-or-create, distinct-trip counting, twin merge | `web/lib/potholes.ts` |
| `score.ts` | Weighted score, gates, status machine | `web/lib/rules.ts` + new |
| `ahead.ts` | Ahead-of-vehicle test and re-arm rule | `ahead.h`, `web/lib/ahead.ts` |
| `geo.ts` | Flat-earth offsets, haversine, heading difference | `ahead.h`, `schema.sql` |
| `validate.ts` | Trust-boundary parsing of every upload | `web/lib/potholes.ts` |
| `params.ts` | Every threshold in one typed object | `DetectorParams`, `rules.ts` |

---

## 7. Sensors and capture on the phone

### 7.1 Motion data

- Source: `DeviceMotionEvent` fields `accelerationIncludingGravity`
  (m/s^2) and `rotationRate` (deg/s). Divide acceleration by 9.80665 to get g.
- On iOS, call `DeviceMotionEvent.requestPermission()` from the tap that starts
  drive mode. If permission is denied, run drive mode camera-only and say so on
  screen.
- Sample rate: whatever the browser gives (usually ~60 Hz on iOS and Android).
  Measure the actual rate from the event `interval` and the timestamps, and
  pass it to the detector as `sampleHz`. Bus ran at 200 Hz, so every window and
  duration below is defined in seconds, never in samples.
- Timestamps: use `event.timeStamp` (monotonic). Use `Date.now()` only to stamp
  the start of the trip.
- If fewer than 30 samples arrive per second for 3 s, show "motion sensor too
  slow, camera only" and turn off the IMU part of the score for that trip.

### 7.2 Location

- `navigator.geolocation.watchPosition` with `enableHighAccuracy: true`.
- Speed: use `coords.speed` when present; otherwise derive it from consecutive
  fixes over a 3 s window. Heading: use `coords.heading` when speed >= 5 km/h;
  otherwise use the bearing between fixes 10 m or more apart. Heading counts as
  unknown below 5 km/h (`MIN_ALERT_SPEED_KMH` in Bus; GPS course is noise
  there).
- Between fixes, interpolate position by speed and heading at each IMU sample,
  as Bus did for the 1 Hz NEO-6M. The detector's distance counter adds
  `speed / 3.6 * dt` per sample.
- Accuracy gate: if `coords.accuracy` is worse than 25 m, events are still
  kept, but they are marked `low_accuracy` and count at 0.5 weight in the crowd
  term.

### 7.3 Gravity and orientation

Port of Bus boot calibration and the `gravityTauS` low-pass:

1. **Initial calibration:** when drive mode starts (the vehicle must be
   stopped, under 3 km/h), average acceleration for 2 s and use it as the
   gravity vector. Bus did the same on boot so that the mounting angle does not
   matter.
2. **Tracking:** a low-pass filter with a 2.0 s time constant keeps gravity
   current during the drive (`alpha = dt / (tau + dt)`).
3. **Recalibration at stops:** whenever speed stays under 1 km/h for 10 s,
   re-average gravity over the last 2 s and call `setGravity()`. This is the
   Bus rule of recalibrating at each stop longer than 10 s.
4. **Mount shift:** if the gravity direction moves more than 10 deg within
   1 s (the phone slipped in its mount, or someone picked it up), drop any open
   capture, ignore triggers for 2 s and recalibrate at the next stop. Count
   these in the trip summary so loose mounts show up in testing.

Sign convention: `dev = a . g_hat - |g|` uses a gravity estimate taken from the
same stream, so a dip below 1 g reads as negative on both iOS and Android, even
though they report acceleration with opposite signs. The week-1 smoke test
checks this on real phones anyway, because the shape classifier depends on it.

### 7.4 Video and frames

- One `getUserMedia` stream: rear camera, `facingMode: environment`, 1280x720
  requested.
- **Frame sampler:** draw to an `OffscreenCanvas` (or a regular canvas on iOS
  if OffscreenCanvas is missing) at 5 fps by default.
- **Rolling buffer:** `MediaRecorder` with 1 s timeslices, keeping the last 6
  chunks in memory. Formats: MP4/H.264 on iOS, WebM on Android, whichever
  `isTypeSupported` accepts first. Nothing from the buffer is written to disk
  unless an event happens.
- **Adaptive load:** if inference takes more than 150 ms per frame, battery is
  under 20%, or the device reports thermal pressure (a frame rate drop on
  `requestVideoFrameCallback`), drop to 2 fps. If it stays slow at 2 fps, turn
  off camera inference and keep IMU-only detection with an on-screen note.

---

## 8. IMU detector (ported from Bus)

### 8.1 Parameters

All values live in `params.ts`. Starting values come from Bus. Mark every
value as **to retune on phone recordings**: a phone in a mount is not a rigid
box bolted to a bus.

| Param | Bus value | Infralert start | Meaning |
|---|---|---|---|
| `sampleHz` | 200 | measured (~60) | Detector sample rate |
| `gravityTauS` | 2.0 | 2.0 | Gravity low-pass time constant |
| `minSpeedKmh` | 8 | 8 | Below this: stops, door slams, handling the phone |
| `speedGate` | true | true | Set false in bench mode only |
| `baseThresholdG` | 0.35 | 0.35 | Trigger at 0 km/h |
| `thresholdPerKmh` | 0.005 | 0.005 | Rougher ride at speed raises the threshold |
| `preS` / `postS` | 0.5 / 0.5 | 1.0 / 1.0 | Capture window; widened so DTW has +-3 m at low speeds |
| `featurePreS` / `featurePostS` | -- | 0.5 / 0.5 | Shape and severity features use the Bus window |
| `spikeMaxS` | 0.08 | 0.08 | Shorter = spike (rock / debris under one wheel) |
| `minGapM` | 10 | 10 | At most one event per 10 m of travel |
| `minGapS` | 0.5 | 0.5 | Also applies when speed is unknown |
| `severityRefKmh` | 30 | 30 | Severity normalized to this speed |
| `severityMedium` | 0.8 | 0.8 | Score >= this is medium |
| `severityHigh` | 1.5 | 1.5 | Score >= this is high |

### 8.2 Per-sample processing

For each motion sample:

1. Update the gravity estimate (7.3), then compute `g_hat` and `|g|`.
2. `dev = a . g_hat - |g|` gives the vertical deviation in g.
3. `w_perp = |w - (w . g_hat) g_hat|`: the gyro rate perpendicular to vertical,
   meaning pitch and roll, which is what a wheel dropping into a hole produces.
4. Add `speed / 3.6 * dt` to the distance counter.
5. Push `(t, dev, w_perp)` into a ring buffer of `preS * sampleHz` samples.
6. **Trigger** when all of these hold:
   - the speed gate passes (speed known and >= `minSpeedKmh`), unless bench mode;
   - `t - lastEventT >= minGapS`;
   - `distance - lastEventDistance >= minGapM` (when speed is known);
   - `|dev| > baseThresholdG + thresholdPerKmh * speedKmh`.
7. When triggered, copy the history ring into the capture, keep capturing
   until `t >= trigger.t + postS`, then run `finish()`.

### 8.3 Features (`finish()`)

Computed on the feature window (+-0.5 s around the trigger):

- `peak_g` = max dev, `trough_g` = min dev, `p2p_g = peak - trough`.
- `duration_s` = time between the first and last sample with `|dev|` above
  half the trigger threshold, plus one sample period.
- `gyro_peak_dps` = max `w_perp`.
- **Shape:**
  - `spike` if `duration_s < spikeMaxS`: a sharp one-off, such as a rock or
    debris under one wheel;
  - `pothole` if the trough comes before the peak: a drop, then a rebound;
  - `bump` otherwise: a rise then a drop, usually longer, such as a speed bump,
    rail crossing or raised manhole.
- **Severity score:** `p2p_g * sqrt(severityRefKmh / max(speed, 10))`, then
  low / medium / high by the thresholds above.
- **DTW window:** the full +-1.0 s `dev` trace, plus the speed at each sample,
  kept for matching (section 10).

### 8.4 Event output

```ts
type ImuEvent = {
  t: number;            // monotonic seconds since trip start
  wallTime: string;     // ISO, from trip start + t
  lat: number; lon: number; accuracyM: number;
  heading: number | null; speedKmh: number | null;
  peakG: number; troughG: number; p2pG: number;
  durationS: number; gyroPeakDps: number;
  shape: "pothole" | "bump" | "spike";
  severity: "low" | "medium" | "high"; severityScore: number;
  window: { dev: Float32Array; speedKmh: Float32Array; sampleHz: number };
};
```

---

## 9. Vision model

### 9.1 Training

- Data: RDD2022. Map its classes to two: D40 (pothole) to `pothole`; D00, D10
  and D20 (longitudinal, transverse and alligator cracks) to `crack`. Drop the
  other labels.
- Hold out a test split by **country** as well as at random, and report both.
  RDD2022 is mostly Japan/India/Czech/Norway/US imagery, and the country split
  shows how well the model transfers to new roads.
- Model: the nano YOLO size, 640 input, trained on the team GPU. Augment with
  brightness/contrast, motion blur, JPEG artifacts, a slight perspective tilt
  and windshield-glare overlays, to look like phone footage through glass.
- Add the team's own replay frames as a final validation set (not for
  training), labeled in a free tool such as CVAT or Label Studio.
- Export to ONNX (opset 17), keeping NMS outside the model so the same JS
  post-processing runs everywhere. Target size under 10 MB; try FP16 and
  dynamic INT8, and keep whichever loses less than 2 mAP50 points.

### 9.2 Inference in the browser

- ONNX Runtime Web: WebGPU if available, else WASM with SIMD and threads. On
  iOS, threads need cross-origin isolation (COOP/COEP headers); without it,
  fall back to single-threaded WASM and measure the cost.
- Input: letterboxed 640x640. Output: class, confidence and box, after
  confidence filtering and NMS at IoU 0.5.
- Thresholds:
  - `conf >= 0.40`: a detection;
  - `0.25 <= conf < 0.40`: a weak detection, used only as a tiebreaker in the
    score and never shown alone;
  - below 0.25: ignored.
- Temporal smoothing: a hazard counts as detected when it appears in 2 of 3
  consecutive sampled frames with overlapping boxes (IoU >= 0.3). This cuts
  flicker and single-frame false positives.

### 9.3 Where the detected hazard is

The camera sees a hazard 5-20 m ahead, before the wheel reaches it. Project the
detection to the ground:

- Assume a mount height of 1.2 m (configurable in settings) and get camera
  pitch from the gravity vector.
- Ground distance from the bottom-center of the box uses the pinhole model with
  the camera's vertical field of view (default 60 deg; calibrated per phone in
  the week-1 smoke test).
- Location = phone position moved `distance` metres along the heading. If the
  heading is unknown, use the phone position and mark the event `projected:
  false`.

### 9.4 Pairing camera and IMU

A camera detection and an IMU event belong to the same physical hazard when
the IMU event happens within 4 s of the detection AND within 25 m of the
projected location along the heading. A paired event is the strongest
evidence. Unpaired events are still kept:

| Evidence | Kept as | Counts toward |
|---|---|---|
| Camera + pothole-shaped jolt | `paired` | model, crowd and shape terms |
| Camera only | `camera` | model term; for potholes, crowd counts half |
| Pothole-shaped jolt only | `imu` | crowd and shape terms |
| Spike only | `imu` with shape spike | attaches to the cluster, but is not a confirming trip |
| Bump only | `imu` with shape bump | never attaches; feeds feature zones (11.4) |

### 9.5 Metrics to report

mAP50 and mAP50-95 per class on both test splits, precision and recall at the
0.40 threshold, a confusion matrix, ms per frame on at least one iPhone and one
Android phone (WebGPU and WASM), and model size.

---

## 10. Matching: same stretch, same shape

Two pothole-shaped IMU windows **match** when:

- they are within 15 m of each other (PostGIS `ST_DWithin` on geography; Bus
  used 10 m with a 2.5-5 m GPS, and phone GPS is worse);
- their headings differ by 45 deg or less, so opposite lanes stay separate
  (Bus `HEADING_TOLERANCE_DEG`). An unknown heading matches anything, as in
  Bus's `heading_diff`;
- both are within the last 30 days;
- their DTW similarity is >= 0.6.

DTW:

1. **Time to distance:** integrate speed over the window, then resample `dev`
   onto 64 evenly spaced points over +-3 m around the trigger. This makes a
   hole hit at 20 km/h and the same hole at 50 km/h line up.
2. **Normalize:** z-normalize each resampled trace (subtract the mean, divide
   by the standard deviation). If the standard deviation is below 0.02 g, treat
   the trace as flat and give it similarity 0.
3. **DTW:** squared-error cost with a Sakoe-Chiba band of 6 samples (10%).
4. **Similarity:** `exp(-d / k)`. `k` starts at 8.0 and is tuned on replay
   recordings so that repeated hits on the same hole score >= 0.7 and hits on
   different holes score < 0.5.

DTW only compares signatures. Severity uses the unnormalized `p2p_g` (8.3).

---

## 11. Clustering, confirmation and lifecycle

### 11.1 Attach or create (port of `ingestEvents`)

For each incoming event, in one transaction:

1. **Duplicate check:** if `(device_id, client_id)` already exists, skip it
   and count it as a duplicate. Re-sent outbox batches are ignored, not
   duplicated (Bus used `UNIQUE (device_id, trip_id, recorded_at)`).
2. **Bump-shaped:** never attach. Store it with outcome `bump_logged` for
   feature-zone detection (11.4).
3. **Feature zone:** if the event is within 15 m of an active feature zone,
   store it with outcome `feature_zone` and stop.
4. **Find the nearest live hazard** of the same category (`pothole` or `crack`)
   within 15 m and 45 deg of heading, whose status is `confirmed` or
   `possibly_fixed`, or `candidate` with a hit in the last 30 days. Attach the
   event to it.
5. **Otherwise** create a new `candidate` at the event location.
6. Recompute every touched hazard (11.2), then run the twin merge (11.3).

Concurrency: Bus used one global advisory lock (`pg_advisory_xact_lock(4242)`).
Infralert locks per grid cell instead: `pg_advisory_xact_lock(hash of a ~50 m
geohash cell)` on the event's cell and its 8 neighbours. This stops two phones
creating twin candidates for the same spot at the same moment without
serializing the whole city.

### 11.2 Recompute (port of `refresh`)

Per hazard, from its attached events:

- **Centre:** the mean position of its paired and IMU events, weighted 2:1
  over camera-only events, because projected camera positions are less exact.
- **Heading:** the circular mean of event headings.
- **`trips`:** count of DISTINCT `(device_id, trip_id)` pairs with a
  qualifying hit in the last 30 days. Qualifying for potholes means a
  pothole-shaped IMU hit or a paired event; for cracks it means a camera
  detection with conf >= 0.40. One phone hitting the same spot twice in one
  trip counts once (Bus rule).
- **`devices`:** count of distinct devices among those trips.
- **Severity:** the mean `severity_score` over pothole-shaped hits (falling
  back to all hits only if there are none, as Bus did). `null` while the
  hazard has only spikes, which shows as "severity unknown".
- **Score and status:** see 11.5 and 11.6.

### 11.3 Twin merge (port of the Bus merge loop)

GPS noise can start two candidates for one pothole when its first hits land
more than 15 m apart. As hits accumulate, their centres drift together. After
every recompute:

1. For each touched hazard, find another live hazard of the same category
   within 15 m and 45 deg.
2. Keep the confirmed one if exactly one of them is confirmed; otherwise keep
   the older ID.
3. Move all events, passes and votes to the kept hazard, then delete the other.
4. Recompute the kept hazard, and put it back in the queue, since its centre
   moved and it may now overlap a third hazard.

Every merge is logged in `hazard_merges` so the history and the demo can show
it.

### 11.4 Feature zones (speed bumps, rail crossings, manholes)

Bus used an admin "dismiss" button. Infralert has no admin, so zones come from
three sources:

1. **Automatic:** 3 or more distinct trips with bump-shaped events within 15 m
   in 30 days, AND no camera pothole detection at that spot, create an
   `auto_bump` zone.
2. **Community votes:** on a hazard's detail screen (parked only), "Not a
   pothole" offers speed bump / rail crossing / manhole or drain / other. Votes
   from 3 distinct devices dismiss the hazard and create a zone with that
   reason.
3. **Moderator:** a team member can create or remove zones on the moderator
   screen (section 13.12).

Events inside a zone are stored but never attach. A zone created by votes is
reviewed if 3 or more new paired events land inside it within 30 days. The
hazard goes back to the moderator queue; it does not reopen automatically,
which avoids flip-flopping.

### 11.5 Weighted confirmation score

```
S = 0.40 * model + 0.25 * crowd + 0.25 * shape + 0.10 * recency
```

| Term | Pothole | Crack |
|---|---|---|
| `model` | Highest smoothed detection confidence among attached events (0 if none) | same |
| `crowd` | `1 - exp(-0.5 * (T - 1))`, where T = weighted distinct trips (camera-only, low-accuracy and manual hits count 0.5) | same, with camera trips |
| `shape` | `0.6 * mean pairwise DTW similarity of pothole-shaped windows + 0.4 * share of IMU hits that are pothole-shaped (not spike)` | Share of passes with the camera on where the model also saw a crack (cracks rarely give a clean jolt) |
| `recency` | 1.0 if the newest hit is under 7 days old, falling linearly to 0 at 30 days | same |

**Gates (all must hold, whatever the score):**

1. At least one detection of the hazard's class with conf >= 0.40 (the model
   has seen it).
2. At least 2 distinct devices.
3. For potholes: pothole-shaped hits from at least 2 distinct devices (the
   same motion signature from multiple people).
4. `S >= 0.70`.

Worked examples (they are also unit tests):

| Case | model | T | crowd | shape | recency | S | Result |
|---|---|---|---|---|---|---|---|
| A: clear pothole, 3 trips | 0.82 | 3 | 0.632 | 0.78 | 1.0 | 0.781 | confirmed |
| B: weak model, 2 trips | 0.55 | 2 | 0.393 | 0.70 | 1.0 | 0.593 | pending |
| C: rock (spikes only) | 0.00 | 3 | 0.632 | 0.20 | 1.0 | 0.308 | pending (fails gate 1) |
| D: strong model, 2 devices | 0.90 | 2 | 0.393 | 0.85 | 1.0 | 0.771 | confirmed |
| E: old hits | 0.82 | 3 | 0.632 | 0.78 | 0.2 | 0.701 | confirmed, close to expiry |

So in practice a pothole needs about 3 trips, as in Bus (`CONFIRM_TRIPS = 3`),
or 2 when the camera is very sure. Every weight and threshold is in
`params.ts`, and the hazard detail screen shows the breakdown of all four
terms with their values in text.

### 11.6 Status machine

```
           new event
              |
              v
  +------> candidate ---- 30 d with no hits ----> expired (deleted from map)
  |           |
  |      gates pass
  |           v
  |       confirmed <---------------------------+
  |           |                                 |
  |   5 clean passes in a row          a new qualifying hit
  |           v                                 |
  |    possibly_fixed ---------------------------+
  |           |
  |   14 d with no hits, OR 1 "fixed" vote, OR 3 "fixed" votes from any state
  |           v
  |       archived (fixed)
  |
  +--- 3 "not a pothole" votes or a moderator ---> dismissed (+ feature zone)
```

- `candidate` is visible only to its contributors, labeled "pending".
- `confirmed` and `possibly_fixed` are public. `possibly_fixed` shows a
  distinct label and an outline shape.
- `expired`, `archived` and `dismissed` are hidden from the map but kept for
  history and export (export filter `status=all`).
- Bus's `confirmed_at` is kept: it is the first time the hazard reached
  confirmed, and it never resets.

### 11.7 Passes and "possibly fixed" (privacy-adapted port of `ingestTrack`)

Bus uploaded GPS breadcrumbs every 8 m and worked out passes on the server.
Infralert never uploads a track. Instead, the **phone** works out passes:

1. When drive mode starts, the phone downloads confirmed and possibly_fixed
   hazards within 10 km (the same cache the alerts use, 14.1).
2. A **pass** happens when the phone comes within 15 m of a cached hazard with
   a heading within 45 deg of the hazard's, at a speed of 8 km/h or more.
3. The pass is `hit: true` if an event attached to that hazard's location
   within 4 s, otherwise `hit: false`. A pass counts only if the IMU was active
   (and, for cracks, the camera too).
4. The phone uploads only `{hazard_id, trip_id, passed_at (rounded to the
   minute), hit, sensors_active}`. There are no coordinates and no route.
5. Server rule (port of the Bus `missed` query): if a hazard's last 5 passes
   from distinct trips all have `hit: false`, it becomes `possibly_fixed`.
   Any qualifying hit sets it back to `confirmed` and clears its pass history
   (Bus `reopen` also cleared passes).

Privacy note for the policy: a pass record still says that a device drove past
a known hazard at about that time. It is stored with the anonymous device ID,
never shown publicly, and deleted with the user's data.

---

## 12. Manual report flow (full original spec)

- **Categories:** pothole, crack/surface damage, debris, malfunctioning
  traffic signal, animal on road, other road hazard.
- **Steps:**
  1. Choose a category.
  2. Confirm the location: a GPS pin, draggable. If location is declined, drop
     a pin by hand. Approximate or hand-placed locations are labeled as such.
  3. Optionally add a photo (camera or library; same crop/blur rule as 16.2)
     and notes (500 characters max).
  4. Review: category, location, photo, notes, and the destination line:
     "Community map only. This is not filed with any city or agency."
  5. Submit and get a report ID (short, human readable, e.g. `IL-7K3Q`).
- **States:** draft, queued, submitted, failed. Drafts are saved to IndexedDB
  on every field change, survive app restarts and offline periods, and retry
  automatically with backoff (5 s, 30 s, 2 min, 10 min, then every 10 min)
  when back online.
- **Duplicate prevention:** before submitting, show existing hazards of the
  same category within 25 m. The user picks "same hazard" (adds a confirmation
  to it) or "new or worse" (creates a new report linked as a recurrence).
- **Effect on scoring:**
  - A manual pothole/crack report attaches like an event: it counts 0.5 in
    `T`, adds nothing to the model or shape terms, and on its own can never get
    past gate 1.
  - Other categories have no model. They appear publicly once 2 distinct
    devices report the same category within 25 m and 7 days, labeled
    "community reported, not AI verified". They expire after 7 days with no
    new report, since debris and animals are short-lived.
- **"Still there" / "Fixed" / "Not a pothole"** buttons on the hazard detail
  screen, available only when not driving (speed under 3 km/h). One vote per
  device per hazard per 24 h.

---

## 13. Screens

13.1 **Onboarding.** Three short cards: what Infralert does, how verification
works, and what leaves the phone. Each permission is explained just before it
is requested, in context, not up front. Every permission is optional unless
the user turns on a feature that needs it.

13.2 **Map.** MapLibre with OpenStreetMap tiles. Confirmed hazards (filled
marker), possibly fixed (outline marker plus a label), and the user's own
pending hazards (dashed marker plus "pending"). Severity uses both marker size
and a text label, never color alone. Filters: category, severity, status,
recency. A "data is community-reported and may be incomplete" line stays
visible.

13.3 **List.** An accessible version of the map: the same data and filters,
sorted by distance from you or from a chosen area. Each row shows category,
severity, status, distance, and when it was last seen.

13.4 **Hazard detail.** Category, severity with the speed-normalized score,
status with plain-language meaning, first and last seen, trips and devices,
the photo, the score breakdown (four bars with numbers and one-line
explanations), merge history ("merged from 2 nearby reports"), and the
Still there / Fixed / Not a pothole buttons when parked.

13.5 **Drive mode.**
- Start only while stopped. Gravity calibrates for 2 s, with a "hold still"
  message.
- Screen: dim, high contrast, one large status line (`Watching the road`,
  `Paused: screen was locked`, `Camera only: motion permission off`), a trip
  timer and an event count.
- Wake Lock is held; if it is lost, show `Paused` when the app is visible
  again.
- No buttons while moving except one full-screen "hold to stop" area (a 1 s
  hold to avoid accidental stops).
- Spoken alerts (14.x) and an optional soft tick when an event is captured.
- When the trip ends: a summary (events, passes, mount shifts, time spent
  paused) and then trip review.

13.6 **Trip review (after parking).** A list of the trip's events, with the
clip synced to the IMU trace and the detection boxes. Each event shows its
shape class and severity. Keep or discard each event, or keep all. Only kept
events and the trip's passes go to the outbox. Unreviewed events are kept for
24 h, then the user is asked once.

13.7 **Replay viewer.** Open any saved event or recorded run. Video, IMU
graph (dev, threshold line, shape markers) and detection boxes play on one
timeline with scrubbing. Detector parameters can be changed live from a side
panel (dev setting) to see the effect immediately.

13.8 **Recorder mode** (section 17.1).

13.9 **Bench mode** (section 17.4).

13.10 **Crowd demo screen** (section 15), labeled "Simulated data" at all
times.

13.11 **My reports.** Drafts, queued, submitted and failed reports plus drive
events, each with its state and a retry button. Shows the outbox size and the
last sync time.

13.12 **Moderator screen** (team accounts only, via a Supabase custom claim):
the dismissed hazards queue, zones under review, the most active devices by
upload count, and buttons to reopen, dismiss, delete a zone, or block a
device.

13.13 **Settings.** Permissions and their status; upload photos on/off; spoken
alerts on/off and the distance unit; mount height and camera field of view;
replay storage cap; export data; delete my data; privacy policy; about and
open-source licenses.

---

## 14. Hazard-ahead alerts (port of `ahead.h` / `DriverApp.tsx`)

### 14.1 Hazard cache

- When drive mode starts, fetch confirmed and possibly_fixed hazards in a
  10 km box. Refresh every 5 minutes, or after driving 3 km from the last
  fetch point.
- Keep the last cache in IndexedDB so alerts still work offline, with a
  "hazard list from N minutes ago" note.

### 14.2 Rule (same constants as Bus)

| Constant | Value |
|---|---|
| `ALERT_RANGE_M` | 100 |
| `ALERT_CONE_DEG` | 30 |
| `SAME_DIRECTION_DEG` | 45 |
| `REARM_DISTANCE_M` | 200 |
| `MIN_ALERT_SPEED_KMH` | 5 |

A hazard is **ahead** when it is within 100 m, the bearing from the phone to it
is within +-30 deg of the phone's heading, and (when the hazard's heading is
known) the hazard's heading is within 45 deg of the phone's, meaning it is on
our side of the road. No alerts below 5 km/h, because GPS heading is noise
there. Distance uses flat-earth offsets, which are accurate over a few hundred
metres (Bus `offsetM`).

### 14.3 Behavior

- Speak once per hazard per pass with `speechSynthesis`: for example "Pothole
  ahead, 80 meters" or "Possible pothole ahead" for possibly_fixed. For high
  severity, a short two-tone chime comes first.
- Re-arm a hazard only after driving 200 m away from it.
- At most one utterance every 5 s; nearer hazards go first.
- Distances are rounded to 10 m, in the user's unit (metres or feet).
- Wording is calm and informational, with no "danger" and no exclamation
  marks.
- Alerts are on by default in drive mode and can be turned off in settings.
- The first time drive mode starts, it says once: "Alerts are a guide only.
  Always follow road signs and your own judgment."

---

## 15. Crowd demo: multi-vehicle simulator (port of `simulate.mjs`)

Judges cannot watch dozens of real drivers, so the separate demo screen shows a
simulated crowd driving through the real production code.

### 15.1 What it simulates

- **Routes:** GeoJSON LineStrings in driving direction
  (`demo/routes.geojson`), drawn along real streets near the school.
- **Vehicles:** N per route (default 3), spread along the route, with speed
  drifting between 15 and 45 km/h, like traffic.
- **Hazards per route,** seeded so they land in the same spots every run:
  - potholes (low/medium/high), about 1 per 600 m, at least 2 per route;
  - one speed bump per route;
  - a one-off rock on about 15% of laps (each lap is a new trip). It must
    never confirm;
  - one crack per route.
- **Signatures:**
  - Pothole: `p2p` at 30 km/h of 0.6 / 1.1 / 1.9 g for low / medium / high,
    scaled by `sqrt(v / 30)`, +-15% jitter, duration 0.08-0.2 s,
    trough-then-peak.
  - Rock: `p2p` 1.0-2.5 g, duration 0.02-0.06 s (spike).
  - Bump: `p2p` 0.8-1.4 g, duration 0.35-0.6 s, peak-then-trough.

  Infralert generates full synthetic `dev` waveforms, not just features, so
  DTW has real signals to compare.
- **Camera:** each pothole is "seen" with probability 0.7 per pass, with
  confidence drawn from N(0.62, 0.10). A crack is seen with probability 0.6,
  confidence N(0.55, 0.10). Rocks and bumps produce no detection; 2% of frames
  produce a weak false detection at a random spot.
- **Misses:** each pothole is driven over on only 85% of passes (lane
  position), as in Bus.
- **GPS noise:** a 2.5 m standard deviation on positions and 3 deg on headings.
  This is enough to make the twin merge happen in front of the judges.
- **Repair:** after `repairAfter` minutes (default 3), one pothole is
  repaired. It stops jolting, and after 5 clean passes the map shows
  "possibly fixed".
- **Controls on screen:** play / pause, speed-up (1-30x, default 8x),
  vehicles per route, seed, reset, "repair now", and live weight sliders for
  the four score terms.
- **Live log** (Bus console messages, as a side panel): "Vehicle 3: new spot
  waiting for more trips", "merged 2 spots that GPS noise had split", "pothole
  confirmed", "rock: 1 trip, not confirmed", "crew repaired a pothole; after 5
  clean passes the map should call it possibly fixed".
- **Tally at the end:** jolts sent (rocks, bumps), new spots, confirmed,
  merged, possibly fixed.

### 15.2 How it runs

- **In the browser (judging demo):** the simulator runs entirely in the page,
  against an in-memory store using the same `packages/core` clustering,
  scoring and status code as the Edge Function. Works offline and touches no
  real data.
- **CLI (backend load test):** `npm run simulate` posts to a staging Supabase
  project through the real `ingest` function, with simulated devices flagged
  `is_simulated`. `--reset` deletes hazards that only simulated devices ever
  reported (Bus `--reset`). It never runs against production data.

---

## 16. Upload, privacy and storage

### 16.1 What leaves the phone

| Data | When | Notes |
|---|---|---|
| Event record (features, shape, severity, location, heading, speed, model class and confidence) | After trip review, on keep | Location stored to 5 decimals (about 1 m) |
| IMU window (+-1 s of `dev` and speed) | With the event | Needed for DTW matching |
| One photo | With the event, only if photo upload is on | Cropped to the detection box + 25% margin, everything outside the box Gaussian-blurred, re-encoded (strips EXIF) |
| Pass records | After trip review | Hazard ID, trip ID, minute, hit, sensors active. No coordinates |
| Manual report | On submit | Category, pin, optional photo (same rule), notes |
| Votes | On tap | Hazard ID, vote type |

Never uploaded: video clips, raw recordings, continuous location, contacts or
device identifiers other than the anonymous Supabase ID.

### 16.2 Photo rule

If there is a detection box, crop to the box plus a 25% margin, blur the rest
of that crop outside the box, and scale to 640 px max. If there is no box (an
IMU-only event), take a crop of the lower-middle third of the frame (the road
surface) and blur its top 30%. No faces or license plates should survive; the
week-1 smoke test checks this on sample frames.

### 16.3 Local storage

| Store | Cap | Retention |
|---|---|---|
| Rolling video buffer | about 6 s, memory only | Overwritten continuously |
| Event clips | 200 MB default (setting) | 14 days, or deleted on discard; oldest first when over the cap |
| Recorder runs | 1 GB default (setting) | Until deleted; show size |
| Outbox | none | Until uploaded |
| Hazard cache | about 2 MB | Replaced on refresh |

### 16.4 Public data

The public view and export show cluster centroids, category, severity, status,
trips and devices counts, and first and last seen to the **day**. They never
show device IDs, trip IDs, event times, individual event positions or routes.

### 16.5 Delete my data

Removes the device's events, IMU windows, photos, passes, votes and manual
reports, then recomputes every affected hazard (which may drop it back to
candidate or remove it). Then it signs out the anonymous user and clears local
stores.

---

## 17. Testing tools: recorder, marks, replay, sweeps, bench mode

There will be no live test drives. These tools are how the detector and model
get tuned and how every claim gets a number.

### 17.1 Recorder mode (port of `firmware/recorder`)

- A dev-setting toggle. When it is on, drive mode also writes the full raw
  streams to IndexedDB:
  - `imu.csv`: `t, ax_g, ay_g, az_g, gx_dps, gy_dps, gz_dps`
  - `gps.csv`: `t, lat, lon, accuracy_m, speed_kmh, heading`
  - `video.mp4|webm`: the whole run, at 720p
  - `marks.csv`: `t, label`
- **Marks:** recorder mode is for passengers, cyclists and walkers only (the
  screen says so). A two-finger tap anywhere drops a mark with label `mark`.
  Labels are edited afterwards in the replay viewer: `pothole`, `rock`,
  `speedbump`, `rail`, `manhole`, `crack`, `nothing`.
- **Export:** a run exports as one ZIP (`runNNN/`) through the share sheet,
  for the tools on a laptop.
- **Sources of recordings:** riding as a passenger, cycling with the phone on
  the handlebars, walking a stroller or cart over known holes, and bench taps.
  Each run is tagged with its vehicle type, because a bike gives different
  amplitudes, so thresholds are tuned per type and the report says which.

### 17.2 Replay CLI (port of `tools/replay`)

`npm run replay -- runs/run001 runs/run002 [options]`

- Feeds each recorded run through `packages/core/detector` (the same code as
  the phone) and through the model, if video is present (`--with-model`,
  using onnxruntime-node).
- Matches each mark to a detection from up to 3 s before it, then lists:
  - every mark: what it was classified as, or `MISSED`;
  - every detection with no mark (not necessarily wrong; check it on the
    plot).
- Writes `replay_events.csv`, a per-label confusion table, and summary
  precision and recall for pothole-shaped detections.
- `--plot` writes an HTML file with the `dev` trace, the threshold line,
  detections and marks.
- `--sweep base_threshold_g=0.25,0.35,0.5`: tunes one parameter at a time
  across all runs, printing the summary per value.
- `--set key=value`: locks in a value before sweeping the next one.
- `--no-speed-gate`: for bench recordings without GPS.
- Tuned values are copied into `params.ts` by hand, with the date and the runs
  used noted in a comment.

### 17.3 Replay inside the app

Replay mode in the app (13.7) can load an exported run, or a run recorded on
the same phone, and push it through the full live pipeline at 1x or faster:
camera frames to the model, IMU to the detector, fake GPS to the event
builder, outbox to a **staging** project. Results are deterministic (same run
gives the same events), which is what the demo video uses.

### 17.4 Bench mode (port of Bus "demo mode")

For the live table demo, with no vehicle:

- Turns off the speed gate, lowers `baseThresholdG` to 0.20 and
  `thresholdPerKmh` to 0, and uses a fake fixed location (the demo venue).
- Tapping or dropping the phone onto a cushion creates an event in seconds; a
  sharp tap shows as `spike` and a slow press-and-lift as `bump`, which
  demonstrates the shape classifier live.
- A banner "Bench mode: test events, not uploaded" is shown at all times.
  Events go only to the in-browser simulator store, never to the real
  backend.

---

## 18. Testing and quality

### 18.1 Unit tests (`packages/core`, Vitest)

- **Detector on synthetic signals** (ported from Bus `test_replay.py`): a
  drop-then-rebound gives `pothole`; rise-then-drop gives `bump`; a 40 ms spike
  gives `spike`; nothing triggers below 8 km/h; the 10 m / 0.5 s debounce
  holds; the threshold scales with speed; severity is normalized by speed; a
  rotated mount (gravity on x) gives the same result as a flat mount.
- **Gravity:** stop recalibration happens after 10 s; a mount shift drops the
  capture.
- **Ahead** (ported from Bus `ahead_test.cpp` and `ahead.test.mjs`): ahead
  within range; behind gives -1; outside the cone gives -1; the opposite lane
  gives -1; an unknown hazard heading passes; re-arm after 200 m.
- **DTW:** identical traces give 1.0; the same trace at 20 vs 50 km/h gives
  >= 0.9 after resampling; a pothole vs a bump gives < 0.5; a flat trace gives
  0.
- **Score:** worked examples A-E from 11.5 match to 3 decimals; each gate
  fails its case on its own.
- **Cluster:** attach within 15 m and 45 deg; the opposite heading creates a
  new candidate; a bump never attaches; a zone suppresses; distinct trips
  count once; the twin merge keeps the confirmed hazard and re-queues it.
- **Validation:** every field's out-of-range value is rejected with a message
  naming the field.

### 18.2 Golden port test

Run Bus `tools/replay/detector.py` and `packages/core/detector.ts` on the same
synthetic ride (200 Hz) and on one real phone recording resampled to 200 Hz.
They must produce the same events: same count, shape and severity, `p2p_g`
within 1e-4. This proves the port is faithful before any phone-specific
retuning. It runs in CI with Python 3, standard library only.

### 18.3 API tests

Against a local Supabase (`supabase start`):

- batch limits;
- an idempotent re-send gives `duplicates = n`;
- rate limit returns 429;
- RLS: another device cannot read my pending hazards; the public sees only
  confirmed and possibly_fixed;
- delete-my-data recomputes hazards.

### 18.4 End-to-end

Playwright on a desktop browser with fake media streams and a replayed IMU
feed:

- onboarding;
- a manual report offline, then online sync;
- drive mode on a replay leads to trip review, upload and a hazard on the map
  (staging);
- the crowd demo reaches confirmed, merged and possibly-fixed within 3 minutes
  at 30x.

### 18.5 Device smoke test (week 1, real iPhone + Android)

A hidden `/smoke` screen checks and records:

- DeviceMotion permission, rate and sign;
- Geolocation speed and heading;
- Wake Lock;
- MediaRecorder MIME support;
- ORT Web backend and ms per frame;
- `speechSynthesis`;
- IndexedDB quota;
- the blur output on a sample frame;
- a camera FOV calibration card.

### 18.6 Field metrics for the write-up

Detector precision and recall per label from replay; model mAP from 9.5;
battery drain per 30 min in drive mode (target <= 10%); phone temperature
behavior (whether it throttles to 2 fps and when); the simulator tally; and
the false-confirmation count (rocks confirmed must be 0).

---

## 19. Data model (Supabase / Postgres + PostGIS)

```sql
-- devices: one per anonymous auth user
create table devices (
  id uuid primary key references auth.users(id) on delete cascade,
  is_simulated boolean not null default false,
  is_moderator boolean not null default false,
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);

create table trips (
  id text not null,                         -- client-generated, [A-Za-z0-9_-]{1,64}
  device_id uuid not null references devices(id) on delete cascade,
  started_at timestamptz not null,
  vehicle text not null check (vehicle in ('car','bike','walk','bench')),
  imu_active boolean not null, camera_active boolean not null,
  mount_shifts int not null default 0, paused_s int not null default 0,
  primary key (device_id, id)
);

create table hazards (
  id bigserial primary key,
  category text not null check (category in
    ('pothole','crack','debris','signal','animal','other')),
  geom geography(point) not null,
  heading real,
  status text not null default 'candidate' check (status in
    ('candidate','confirmed','possibly_fixed','archived','expired','dismissed')),
  score real not null default 0,
  score_parts jsonb not null default '{}',  -- {model, crowd, shape, recency}
  severity text check (severity in ('low','medium','high')),
  severity_score real,
  trips int not null default 0,
  devices int not null default 0,
  hits int not null default 0,
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  confirmed_at timestamptz,
  status_changed_at timestamptz not null default now(),
  status_note text,
  ai_verified boolean not null default false  -- false for manual-only categories
);
create index on hazards using gist (geom);
create index on hazards (status, last_seen);

create table events (
  id bigserial primary key,
  client_id uuid not null,                  -- idempotency key from the outbox
  device_id uuid not null references devices(id) on delete cascade,
  trip_id text not null,
  kind text not null check (kind in ('paired','camera','imu','manual')),
  category text not null,
  recorded_at timestamptz not null,
  geom geography(point) not null,
  accuracy_m real, low_accuracy boolean not null default false,
  projected boolean not null default false,
  heading real, speed_kmh real,
  -- IMU features (null for camera-only / manual)
  peak_g real, trough_g real, p2p_g real, duration_s real, gyro_peak_dps real,
  shape text check (shape in ('pothole','bump','spike')),
  severity_score real,
  imu_window real[],                        -- 64 resampled + raw window, see 10
  -- model
  model_class text, model_conf real,
  photo_path text, notes text,
  hazard_id bigint references hazards(id),
  outcome text not null check (outcome in
    ('clustered','bump_logged','feature_zone','rejected_blocked')),
  received_at timestamptz not null default now(),
  unique (device_id, client_id)
);
create index on events (hazard_id);
create index on events using gist (geom);
create index on events (device_id, received_at);

create table passes (
  hazard_id bigint not null references hazards(id) on delete cascade,
  device_id uuid not null references devices(id) on delete cascade,
  trip_id text not null,
  passed_at timestamptz not null,           -- rounded to the minute
  hit boolean not null,
  imu_active boolean not null, camera_active boolean not null,
  primary key (hazard_id, device_id, trip_id)
);

create table feature_zones (
  id bigserial primary key,
  geom geography(point) not null,
  reason text not null check (reason in
    ('auto_bump','speed bump','rail crossing','manhole or drain','other')),
  hazard_id bigint references hazards(id),
  under_review boolean not null default false,
  created_by text not null check (created_by in ('auto','votes','moderator')),
  created_at timestamptz not null default now()
);
create index on feature_zones using gist (geom);

create table votes (
  hazard_id bigint not null references hazards(id) on delete cascade,
  device_id uuid not null references devices(id) on delete cascade,
  vote text not null check (vote in ('still_there','fixed','not_pothole')),
  reason text,
  created_at timestamptz not null default now()
);
create unique index votes_one_per_day
  on votes (hazard_id, device_id, vote, (date_trunc('day', created_at)));

create table hazard_merges (
  kept bigint not null, gone bigint not null,
  merged_at timestamptz not null default now()
);
```

**RLS:**

- `hazards`: anyone can select rows with status `confirmed` or
  `possibly_fixed`. A device can also select its own `candidate` hazards (via
  a join on its events). Inserts and updates only through the `ingest`
  function (service role).
- `events`, `passes`, `trips`, `votes`: a device can select its own rows; all
  writes go through Edge Functions.
- `feature_zones`, `hazard_merges`: public select of non-identifying columns;
  moderator write.
- Storage `photos`: private. Signed URLs (1 h) are issued only for photos on
  public hazards, by the function that lists hazards.

**Housekeeping job** (Supabase cron, every 15 min):

- candidates with no hit in 30 days become `expired`;
- possibly_fixed hazards with no hit in 14 days become `archived`;
- auto feature zones are created (11.4);
- other-category community hazards expire after 7 days.

---

## 20. API (Edge Functions)

All functions require the anonymous JWT; `export` and `hazards` are also
reachable without it, read-only.

| Function | Method | Body / query | Returns |
|---|---|---|---|
| `ingest` | POST | `{ trip, events[], passes[] }` | `{accepted, duplicates, clustered, bumpsLogged, inFeatureZone, newCandidates, newlyConfirmed, merged, passes}` (Bus `IngestResult` + passes) |
| `report` | POST | manual report | `{ reportId, hazardId, duplicateOf? }` |
| `vote` | POST | `{ hazardId, vote, reason? }` | updated hazard summary |
| `hazards` | GET | `bbox`, `category`, `status`, `since` | public hazards + the caller's pending ones |
| `hazard` | GET | `id` | detail + score breakdown + merge history |
| `export` | GET | `format=csv\|geojson`, `category`, `severity`, `status`, `since` | file download |
| `delete-me` | POST | -- | `{ deleted: counts }` |
| `moderate` | POST | moderator actions | result |

### 20.1 Validation at the trust boundary (port of `parseEventBatch`)

Every field is checked before anything touches the database. A failure returns
400 with a message naming the field and index (`events[3]: speed_kmh must be a
number between 0 and 200`).

| Field | Rule |
|---|---|
| `trip.id` | `^[A-Za-z0-9_-]{1,64}$` |
| `events` | array of 1-500 items |
| `passes` | array of 0-2000 items |
| `client_id` | UUID |
| `recorded_at` | ISO or epoch ms; not more than 5 min in the future; not older than 90 days |
| `lat` / `lon` | -90..90 / -180..180 |
| `heading` | 0..360 or null |
| `speed_kmh` | 0..200 or null |
| `peak_g`, `trough_g` | -16..16 |
| `p2p_g` | 0..32 |
| `duration_s` | 0..10 |
| `gyro_peak_dps` | 0..4000 or null |
| `shape` | pothole / bump / spike |
| `severity_score` | 0..100 |
| `imu_window` | 64..256 finite numbers in -16..16 |
| `model_class` | pothole / crack or null |
| `model_conf` | 0..1 or null |
| `notes` | at most 500 characters, plain text |
| photo | JPEG or WebP, at most 400 KB, at most 640 px, uploaded with a signed upload URL issued by `ingest` |

### 20.2 Abuse limits

Anonymous auth makes it cheap to fake many devices (a Sybil attack). The
mitigations are:

- Rate limits per device: 300 events/h, 2000 passes/h, 30 manual reports/day,
  100 votes/day. Above these, return 429.
- Per IP: 20 new anonymous devices per day (Supabase auth rate limit).
- Devices younger than 24 h count 0.5 in `T`.
- Moderators can block a device: its events are kept but stop counting, and
  affected hazards are recomputed.
- The write-up states plainly that the crowd threshold resists honest noise,
  not a determined attacker. Stronger identity is future work.

---

## 21. Export (port of Bus `/api/export`)

- CSV and GeoJSON of hazards. By default only `confirmed` and
  `possibly_fixed`; `status=all` includes archived and dismissed.
- Columns: `id, category, status, severity, severity_score, lat, lon (5
  decimals), heading, trips, devices, first_seen (date), last_seen (date),
  confirmed_at (date), ai_verified, map_url`.
- Linked from the list screen ("Download data") and from settings.
- A header comment and a README line: community-reported, may be incomplete,
  not an official record. The license is chosen in the repo (suggested: CC BY
  4.0 for data; OpenStreetMap attribution kept for the map).

---

## 22. Non-functional requirements

- **Browsers:** iOS Safari 16.4+ (as an installed PWA, for Wake Lock and
  better storage), current Chrome on Android. Desktop for the map, list,
  replay, export and the demo screen.
- **Performance:**
  - map and list interactions under 100 ms on a mid-range phone;
  - inference at 5 fps without dropping DeviceMotion samples (the detector
    runs on the main thread or in a dedicated worker; the model runs in its
    own worker);
  - first load under 3 s on 4G, with the model fetched in the background and
    cached by the service worker.
- **Battery and heat:** <= 10% battery per 30 min of drive mode on the test
  phones (measured, reported); automatic step-down to 2 fps, then IMU only.
- **Offline:** the app shell, model, hazard cache, drafts, outbox and replay
  all work offline.
- **Accessibility:** WCAG 2.1 AA contrast; screen-reader labels on every
  control and marker; a list alternative to every map; text scales to 200%;
  status and severity never shown by color alone; drive-mode status announced
  through a live region; all actions reachable by keyboard on desktop.
- **Localization:** all copy in one strings file; `Intl` for dates, numbers
  and distances; metric or imperial follows the locale, with an override in
  settings.
- **Security:**
  - HTTPS only, with a strict CSP;
  - COOP/COEP for ORT threads;
  - no secrets in the client except the Supabase anon key;
  - the service role only in Edge Functions;
  - least-privilege RLS;
  - private storage with signed URLs.

---

## 23. Repository layout

```
infralert/
  app/                 Vite + React PWA (screens, workers, sensors, outbox)
  packages/core/       shared TS: detector, gravity, dtw, cluster, score,
                       ahead, geo, validate, params (+ Vitest tests)
  supabase/
    migrations/        SQL from section 19
    functions/         ingest, report, vote, hazards, hazard, export,
                       delete-me, moderate, housekeeping
  model/               training + export scripts, dataset mapping, eval report
  tools/
    replay/            replay CLI, sweep, plot (Node)
    golden/            Bus detector.py golden test harness
    simulate/          CLI simulator (posts to staging)
  demo/                routes.geojson, seeded scenarios, recorded runs
  docs/                write-up, slides, privacy policy, demo script
```

---

## 24. Work split (2 people)

**A -- Backend (and the shared core logic it runs):**

- Supabase project, migrations, PostGIS, RLS, anonymous auth, storage
  policies.
- `ingest`: validation, rate limits, idempotency, per-cell locks, clustering,
  twin merge, recompute, status machine, passes, feature zones.
- `packages/core`: `cluster.ts`, `score.ts`, `validate.ts`, `dtw.ts` (shared
  with B).
- `hazards`, `hazard`, `export`, `vote`, `report`, `delete-me`, `moderate`,
  housekeeping.
- CLI simulator and staging seed; API tests; the golden port test harness.

**B -- Model + frontend:**

- RDD2022 mapping, training, evaluation, ONNX export, quantization.
- `packages/core`: `detector.ts`, `gravity.ts`, `ahead.ts`, `geo.ts`.
- Sensors, frame sampler, ORT Web worker, rolling buffer, event builder,
  pairing, projection, photo blur.
- All screens, outbox, offline, PWA install, spoken alerts, recorder, replay
  viewer, bench mode, in-browser simulator UI.
- The device smoke-test screen.

**Shared:** `params.ts` tuning from replay runs, demo routes, demo video,
write-up and slides, README.

---

## 25. Build order (riskiest first; no dates, deadline not fixed)

1. **Smoke test on real phones:** motion, GPS, Wake Lock, MediaRecorder, ORT
   Web, speech. This decides everything else.
2. **Recorder mode + export:** start collecting runs at once (bike, passenger,
   bench).
3. **Port the detector:** `detector.ts` + Vitest synthetic tests + the golden
   test against Bus `detector.py`.
4. **Replay CLI:** marks matching and sweeps. First tuning pass on the
   collected runs.
5. **Model:** train, evaluate, export; then ORT Web in a worker; measure.
6. **Supabase:** schema, RLS, `ingest` with clustering and the twin merge,
   `hazards`.
7. **Drive mode end to end:** event builder, pairing, outbox, trip review,
   upload, map.
8. **Scoring + DTW + status machine,** passes, possibly fixed, feature zones.
9. **In-browser simulator** and the crowd demo screen.
10. **Spoken alerts** with the hazard cache.
11. **Manual report flow** (full), votes, duplicate prompt.
12. **Export, delete-my-data, moderator screen,** housekeeping.
13. **Bench mode, accessibility pass,** localization pass.
14. **Metrics collection,** demo video, write-up, slides.

---

## 26. Deliverables

### 26.1 Demo video (3-4 min outline)

1. The problem: potholes, slow reporting, and why one report is not enough
   (20 s).
2. Drive mode on a replayed run: boxes on the camera feed, the IMU trace,
   pothole/bump/spike shapes, a spoken alert (60 s).
3. Trip review and the blurred photo; what leaves the phone (30 s).
4. The crowd demo: vehicles drive, a rock fails to confirm, a speed bump is
   ignored, a twin merges, a pothole confirms with its score breakdown, a
   repair leads to possibly fixed (60 s).
5. Bench mode live: a tap shows spike and a press shows bump (15 s).
6. Numbers: mAP, latency, detector precision/recall, battery, false
   confirmations = 0 (20 s).
7. Honest limits and next steps (15 s).

### 26.2 Written report / slides

Problem; prior work (the RoadWatch prototype and the team's Bus device, and
why the move to phone-only); system design; the AI (YOLO fine-tune, IMU shape
classifier, DTW matching, weighted fusion with worked examples); privacy by
design; evaluation (every metric in 18.6); limits (RDD2022 domain gap, phone
mounts, anonymous-identity Sybil risk, no live test drives, no agency
integration); future work (native iOS with background capture, agency
integrations, learned embeddings for bump signatures, a fleet pilot on real
buses using the Bus hardware).

### 26.3 Public repository

README with setup, a live link, architecture diagram, params and how they were
tuned, the license, the privacy policy, a credit to the RoadWatch reference
project, and the sources of everything ported from Bus.

---

## 27. Acceptance criteria

- [ ] The PWA installs and runs on an iPhone and an Android phone; the smoke
  test passes on both.
- [ ] The golden test shows `detector.ts` matches Bus `detector.py` on shared
  input.
- [ ] On labeled recordings, the replay CLI reports pothole-shaped precision
  and recall, and the numbers are in the write-up.
- [ ] Drive mode on a replayed run gives the same events every time, with no
  touch while "moving".
- [ ] Bump-shaped events never attach to a hazard; spikes alone never confirm.
- [ ] Kept events upload exactly once after offline retries; photos are blurred
  outside the hazard box; no video, track or EXIF leaves the phone.
- [ ] A hazard stays hidden from other devices until every gate in 11.5 is met.
- [ ] Twin candidates from GPS noise merge into one hazard.
- [ ] 5 clean passes turn a confirmed hazard into possibly fixed; a new hit
  turns it back.
- [ ] Spoken alerts follow the 100 m / 30 deg / same-side / 200 m re-arm rule.
- [ ] The crowd demo screen shows confirm, reject (rock), ignore (bump), merge
  and possibly fixed with the production code, and is labeled simulated.
- [ ] Manual reports work without the camera; drafts survive restart and
  offline; the duplicate prompt appears within 25 m.
- [ ] Map and list show the same hazards; status and severity are readable
  without color.
- [ ] Export gives valid CSV and GeoJSON with no identifying fields.
- [ ] Delete-my-data removes the device's data and recomputes hazards.
- [ ] No emergency calls, no claim of agency filing, no public reporter
  identity, no continuous upload.

---

## 28. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| RDD2022 domain gap (car-mounted imagery, mostly other countries) | Model misses hazards on phone footage | Phone-like augmentation; validate on our own replay frames early; the weak-detection band; IMU carries the case when the camera is unsure |
| Phone mount wobble (Bus warned that loose mounts create fake spikes) | False triggers, bad shapes | Mount-shift detection; spike class; retune thresholds per vehicle type; recommend a rigid mount in onboarding |
| ~60 Hz motion rate vs Bus's 200 Hz | Short spikes are poorly resolved | Durations defined in seconds; verify the spike rule on recordings; widen `spikeMaxS` if needed |
| iOS PWA limits (motion permission, Wake Lock, MediaRecorder codecs, ORT threads) | Drive mode is degraded on iPhone | Week-1 smoke test; fallbacks for each (camera-only, single-thread WASM, MP4) |
| Phone GPS error (5-15 m) | Split clusters, wrong passes | 15 m radius, twin merge, accuracy gate, heading check |
| Bike/walk recordings differ from cars | Tuned thresholds do not transfer | Tune per vehicle type; state it in the report; simulator covers the car case |
| Sybil attacks with anonymous auth | Fake confirmations | Rate limits, new-device weighting, model gate, moderator block; stated as a limit |
| Battery and heat | Throttling, user drop-off | Adaptive fps, IMU-only fallback, measured and reported |
| Full scope, 2 people, no cut list | Unfinished features | Risk-first build order (25); the core and simulator make the demo safe even if field data is thin |
| Two implementations drifting (Bus had C++ and Python) | Inconsistent results | One TS core used everywhere; a golden test only against the Bus reference |

---

## 29. What was borrowed from Bus (traceability)

| # | Feature | Bus source | Where in this spec |
|---|---|---|---|
| 1 | Shape classifier pothole/bump/spike with gyro feature | `firmware/bus/detector.h`, `tools/replay/detector.py` | 8.2-8.3, 9.4, 11.1 |
| 2 | Speed-scaled threshold, speed-normalized severity | `DetectorParams`, `finish()`, `web/lib/rules.ts` | 8.1, 8.3, 11.2 |
| 3 | Distinct trips not raw hits; 10 m / 0.5 s debounce | `refresh` in `web/lib/potholes.ts`, `shouldTrigger()` | 8.2, 11.2, 11.5 |
| 4 | 30-day candidate expiry; possibly fixed after 5 clean passes; reopen clears passes | `rules.ts`, `listPotholes`, `ingestTrack`, `setStatus` | 11.6, 11.7 |
| 5 | Twin-cluster merge as GPS drift averages out | merge loop in `ingestEvents` | 11.3 |
| 6 | Hazard-ahead alert: 100 m, +-30 deg, same side, 200 m re-arm, 5 km/h minimum, spoken | `firmware/bus/ahead.h`, `web/lib/ahead.ts`, `components/DriverApp.tsx` | 14 |
| 7 | Seeded multi-vehicle simulator with rocks, bumps, repairs, reset | `web/scripts/simulate.mjs` | 15 |
| 8 | Recorder with marks, replay CLI, sweeps, plots, parity check | `firmware/recorder`, `tools/replay`, `firmware/bus/test` | 17, 18.2 |
| 9a | Gravity calibration at start and at stops > 10 s | Bus spec "Orientation", `bus.ino` | 7.3 |
| 9b | Trust-boundary validation, batch limits, idempotent re-send | `parseEventBatch`, `UNIQUE (device_id, trip_id, recorded_at)` | 20.1, 11.1 |
| 9c | CSV/GeoJSON export | `web/app/api/export` | 21 |
| -- | Bench/demo mode (lowered threshold, no speed gate) | Bus spec "Live desk demo" | 17.4 |
| -- | Dismissed zones (as community votes + auto zones) | `dismissed_zones`, `setStatus` | 11.4 |

Not borrowed: the ESP32 firmware and hardware, the carrier PCB, the
single-admin login, 311 report generation, and the daily summary email.
