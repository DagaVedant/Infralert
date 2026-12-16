import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { Skeleton } from '../components/Skeleton';
import { Trace } from '../components/Trace';
import { benchVenue, type BenchInjectKind } from '../data/mock';
import type { EventShape } from '../data/types';
import { modelEvaluation } from '../data/modelEvaluation';
import { benchDetector, benchResult, injectSynthetic, type BenchResult } from '../lib/bench';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { requestMotionAccess } from '../lib/vision/driveCamera';
import { formatNumber } from '../lib/format';
import { strings } from '../strings';
import './BenchScreen.css';

const G = 9.80665;
const BENCH_THRESHOLD_G = 0.2;
const TRACE_SAMPLES = 120;

type Decision = BenchResult & { detected: boolean };

function shapeReason(shape: EventShape): string {
  if (shape === 'pothole') return strings.benchScreen.reasonPothole;
  if (shape === 'bump') return strings.benchScreen.reasonBump;
  return strings.benchScreen.reasonSpike;
}

type Listening = 'off' | 'calibrating' | 'on' | 'motion_off';

/** Feeds the phone's motion into the bench detector while listening. */
function useBenchSensors(onEvent: (result: BenchResult) => void) {
  const [listening, setListening] = useState<Listening>('off');
  const [trace, setTrace] = useState<number[]>([]);
  const stopRef = useRef<(() => void) | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setListening('off');
  };

  const start = async () => {
    if (!(await requestMotionAccess())) {
      setListening('motion_off');
      return;
    }
    const bench = benchDetector(benchVenue);
    let t0: number | null = null;
    let recent: number[] = [];
    let frame = 0;
    const listener = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (typeof a?.x !== 'number' || typeof a.y !== 'number' || typeof a.z !== 'number') return;
      const r = event.rotationRate;
      t0 ??= event.timeStamp;
      const result = bench.push(
        (event.timeStamp - t0) / 1000,
        [a.x / G, a.y / G, a.z / G],
        [r?.beta ?? 0, r?.gamma ?? 0, r?.alpha ?? 0],
      );
      if (bench.detector.lastDev !== null) {
        recent = [...recent.slice(-(TRACE_SAMPLES - 1)), bench.detector.lastDev];
        setListening((current) => (current === 'calibrating' ? 'on' : current));
        // redraw the trace about 15 times a second
        if (++frame % 4 === 0) setTrace(recent);
      }
      if (result) onEventRef.current(benchResult(result, 'phone'));
    };
    window.addEventListener('devicemotion', listener);
    stopRef.current = () => window.removeEventListener('devicemotion', listener);
    setTrace([]);
    setListening('calibrating');
  };

  useEffect(() => () => stopRef.current?.(), []);

  return { listening, trace, start, stop };
}

function ModelEvaluation() {
  return (
    <section className="bench-model-evaluation" aria-labelledby="bench-model-evaluation-title">
      <h2 id="bench-model-evaluation-title">Model evaluation</h2>
      <p className="bench-model-evaluation__intro">
        Reported photo-test results at a confidence threshold of{' '}
        {modelEvaluation.confidenceThreshold.toFixed(2)}.
      </p>
      <div className="bench-model-evaluation__metrics">
        <div>
          <span className="bench-model-evaluation__label">Overall precision</span>
          <strong>{modelEvaluation.overallPrecision}</strong>
          <span>
            When the model flags road damage, it is right about {modelEvaluation.overallPrecision}{' '}
            of the time on {modelEvaluation.heldOutImages} held-out test images from{' '}
            {modelEvaluation.countryCount} countries.
          </span>
        </div>
        <div>
          <span className="bench-model-evaluation__label">US crack precision</span>
          <strong>{modelEvaluation.usCrackPrecision}</strong>
          <span>On {modelEvaluation.usTestImages} US test images.</span>
        </div>
      </div>
      <p className="bench-model-evaluation__recall">
        <strong>Low recall: {modelEvaluation.overallRecall} overall.</strong> At this threshold, the
        model misses many instances of damage in a single frame.
      </p>
      <p className="bench-model-evaluation__caveat">
        On the separate Czech test split, precision is {modelEvaluation.czechPrecision} and recall is{' '}
        {modelEvaluation.czechRecall}, so the multi-country random split does not establish
        cross-region performance.
      </p>
      <p className="bench-model-evaluation__caveat">
        These are tests on road-damage photos, not phone-through-windshield driving results. This
        bench simulator is separate: it does not load the model or perform inference.
      </p>
      <p className="bench-model-evaluation__sources">
        Sources: {modelEvaluation.sources.join(' · ')}
      </p>
    </section>
  );
}

export function BenchScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const [latest, setLatest] = useState<Decision | null>(null);
  const [history, setHistory] = useState<Decision[]>([]);
  const record = (decision: Decision) => {
    setLatest(decision);
    setHistory((prev) => [decision, ...prev]);
  };
  const sensors = useBenchSensors((result) => record({ ...result, detected: true }));

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  const inject = (kind: BenchInjectKind) => {
    const result = injectSynthetic(kind, benchVenue);
    record(result
      ? { ...result, detected: true }
      : { id: `missed-${Date.now()}`, source: kind, shape: kind, severity: 'low', p2pG: 0, durationS: 0, at: new Date().toISOString(), detected: false });
  };

  const accepted = history.filter((h) => h.detected).length;
  const rejected = history.length - accepted;

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.benchScreen.title} />
        <div className="screen-scroll">
          <Skeleton rows={5} />
          <ModelEvaluation />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.benchScreen.title} />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.benchScreen.errorTitle}</strong>
            <div>{strings.benchScreen.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.benchScreen.errorTitle}
            body={strings.benchScreen.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
          <ModelEvaluation />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.benchScreen.title} />
        <div className="screen-scroll">
          <EmptyState
            icon="science"
            title={strings.benchScreen.emptyTitle}
            body={strings.benchScreen.emptyBody}
            actionLabel={strings.benchScreen.injectPothole}
            onAction={() => inject('pothole')}
          />
          <ModelEvaluation />
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <AppBar showBack title={strings.benchScreen.title} />
      <div className="screen-scroll bench-screen">
        <Banner variant="info">{strings.benchScreen.banner}</Banner>

        {offline ? (
          <Banner variant="offline">
            <strong>{strings.benchScreen.offlineTitle}</strong>
            <div>{strings.benchScreen.offlineBody}</div>
          </Banner>
        ) : null}

        <p className="bench-blurb">{strings.benchScreen.blurb}</p>
        <p className="bench-venue">
          {benchVenue.label}: {formatNumber(benchVenue.lat, 4)},{' '}
          {formatNumber(benchVenue.lon, 4)}
        </p>

        <section className="bench-inject">
          <h2>{strings.benchScreen.phoneTitle}</h2>
          <p className="bench-blurb">{strings.benchScreen.phoneBody}</p>
          {sensors.listening === 'motion_off' ? (
            <Banner variant="error">{strings.benchScreen.motionOff}</Banner>
          ) : null}
          {sensors.listening === 'calibrating' || sensors.listening === 'on' ? (
            <>
              <p className="bench-venue" role="status">
                {sensors.listening === 'calibrating' ? strings.benchScreen.calibrating : strings.benchScreen.listening}
              </p>
              <Trace samples={sensors.trace} threshold={BENCH_THRESHOLD_G} label={strings.benchScreen.traceLabel} />
              <Button variant="secondary" size="sm" onClick={sensors.stop}>
                {strings.benchScreen.stopListening}
              </Button>
            </>
          ) : (
            <Button variant="primary" size="sm" onClick={() => void sensors.start()}>
              {strings.benchScreen.listen}
            </Button>
          )}
        </section>

        <section className="bench-inject">
          <h2>{strings.benchScreen.injectTitle}</h2>
          <div className="bench-inject__row">
            <Button variant="primary" size="sm" onClick={() => inject('pothole')}>
              {strings.benchScreen.injectPothole}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => inject('bump')}>
              {strings.benchScreen.injectBump}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => inject('spike')}>
              {strings.benchScreen.injectSpike}
            </Button>
          </div>
        </section>

        <section className="bench-result">
          <h2>{strings.benchScreen.resultTitle}</h2>
          {latest ? (
            <Group>
              <Row
                title={strings.benchScreen.source}
                trailing={
                  latest.source === 'phone'
                    ? strings.benchScreen.sourcePhone
                    : strings.benchScreen.sourceSynthetic(latest.source)
                }
              />
              <Row
                title={strings.benchScreen.decision}
                trailing={latest.detected ? strings.benchScreen.accepted : strings.benchScreen.rejected}
              />
              {latest.detected ? (
                <>
                  <Row title={strings.benchScreen.shape} trailing={latest.shape} />
                  <Row title={strings.benchScreen.severity} trailing={strings.severity[latest.severity]} />
                  <Row title={strings.benchScreen.p2p} trailing={`${formatNumber(latest.p2pG, 2)} g`} />
                  <Row
                    title={strings.benchScreen.duration}
                    trailing={`${formatNumber(latest.durationS, 3)} s`}
                  />
                </>
              ) : null}
              <Row
                title={strings.benchScreen.reason}
                subtitle={latest.detected ? shapeReason(latest.shape) : strings.benchScreen.notDetected}
              />
            </Group>
          ) : (
            <p className="bench-empty-result">{strings.benchScreen.noResult}</p>
          )}
        </section>

        <section className="bench-tally">
          <h2>{strings.benchScreen.tallyTitle}</h2>
          <div className="bench-tally__grid">
            <div>
              <span className="bench-tally__label">{strings.benchScreen.tallyAccepted}</span>
              <span className="bench-tally__value">{accepted}</span>
            </div>
            <div>
              <span className="bench-tally__label">{strings.benchScreen.tallyRejected}</span>
              <span className="bench-tally__value">{rejected}</span>
            </div>
            <div>
              <span className="bench-tally__label">{strings.benchScreen.tallyTotal}</span>
              <span className="bench-tally__value">{history.length}</span>
            </div>
          </div>
        </section>
        <ModelEvaluation />
      </div>
    </div>
  );
}
