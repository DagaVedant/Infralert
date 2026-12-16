import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Group } from '../../components/Group';
import { Icon } from '../../components/Icon';
import { Row } from '../../components/Row';
import { Skeleton } from '../../components/Skeleton';
import { Toggle } from '../../components/Toggle';
import { formatDuration, formatNumber } from '../../lib/format';
import { replayEventsCsv, replayRun, replaySummary, scoreReplay } from '../../lib/runs/replay';
import { MARK_LABELS, nextRunName, type MarkLabel, type RecordedRun } from '../../lib/runs/run';
import { runFromFiles } from '../../lib/runs/runFiles';
import { getRun, hasRun, listRuns, saveRun } from '../../lib/runs/runStore';
import { shareOrDownload } from '../../lib/runs/shareFile';
import { getSettings } from '../../lib/settings';
import { uuid } from '../../lib/uuid';
import { strings } from '../../strings';
import { DEFAULT_DETECTOR_PARAMS, type DetectionMarker } from '../dev/detect';
import { ReplayImuGraph, type GraphMark } from '../dev/ReplayImuGraph';

const percent = (value: number | null) => (value === null ? strings.replayScreen.notApplicable : `${Math.round(value * 100)}%`);

/**
 * Replay of a run recorded on this phone or opened from an export (spec 13.7
 * and 17.3): the phone's own detector runs over it, the user marks the real
 * potholes, and hits, misses, precision and recall update as they go.
 */
export function RunReplay({ id, offline }: { id: string; offline: boolean }) {
  const navigate = useNavigate();
  // undefined while loading; a run this phone never saved is known missing at once
  const [run, setRun] = useState<RecordedRun | null | undefined>(() => (hasRun(id) ? undefined : null));
  const [thresholdG, setThresholdG] = useState(DEFAULT_DETECTOR_PARAMS.thresholdG);
  const [speedGate, setSpeedGate] = useState(true);
  const [t, setT] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    if (!hasRun(id)) {
      setRun(null);
      return;
    }
    setRun(undefined);
    getRun(id).then((found) => {
      if (!active) return;
      setRun(found);
      setT(0);
      if (found?.vehicle === 'bench') setThresholdG(0.2);
    }).catch(() => {
      if (active) setRun(null);
    });
    return () => {
      active = false;
    };
  }, [id]);

  const result = useMemo(
    () => (run ? replayRun(run, { baseThresholdG: thresholdG, speedGate }) : null),
    [run, thresholdG, speedGate],
  );
  const score = useMemo(() => (run && result ? scoreReplay(result.detections, run.marks) : null), [run, result]);

  const openFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (!files.length) return;
    setProblem(null);
    try {
      const names = (await listRuns()).map((r) => r.name);
      const opened = await runFromFiles(files, uuid(), nextRunName(names));
      await saveRun(opened, getSettings().replayCapMb * 1_000_000);
      navigate(`/replay/${opened.id}`, { replace: true });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : strings.recorderScreen.openFileError);
    }
  };

  const filePicker = (
    <input
      ref={fileRef}
      type="file"
      accept=".zip,.csv,.json,application/zip,text/csv"
      multiple
      hidden
      onChange={(event) => void openFiles(event)}
    />
  );

  if (run === undefined) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.replayScreen.title} />
        <div className="screen-scroll">
          <Skeleton rows={6} />
        </div>
      </div>
    );
  }

  if (!run || !result || !score) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.replayScreen.title} />
        <div className="screen-scroll">
          {problem ? <Banner variant="error">{problem}</Banner> : null}
          <EmptyState
            icon="movie"
            title={strings.replayScreen.emptyTitle}
            body={strings.replayScreen.emptyBody}
            actionLabel={strings.recorderScreen.openFile}
            onAction={() => fileRef.current?.click()}
          />
          {filePicker}
        </div>
      </div>
    );
  }

  const start = run.imu[0]?.[0] ?? 0;
  const indexAt = (time: number) => Math.min(result.trace.length - 1, Math.max(0, Math.round((time - start) * result.traceHz)));
  const markers: DetectionMarker[] = result.detections.map((d) => ({
    index: indexAt(d.t),
    t: d.t,
    shape: d.shape,
    peakG: d.p2pG,
  }));
  const graphMarks: GraphMark[] = score.marks.map(({ mark, detection }) => ({
    index: indexAt(mark.t),
    hit: mark.label === 'pothole' ? detection?.shape === 'pothole' : null,
  }));

  const updateMarks = (marks: RecordedRun['marks']) => {
    const next = { ...run, marks: [...marks].sort((a, b) => a.t - b.t) };
    setRun(next);
    void saveRun(next).catch(() => setProblem(strings.recorderScreen.saveError));
  };

  const summary = replaySummary(run, result, score);
  const hasGps = run.gps.some((row) => row[4] !== null);

  return (
    <div className="screen replay-screen">
      <AppBar showBack title={strings.replayScreen.title} />
      <div className="replay-layout">
        <div className="replay-main">
          {offline ? (
            <Banner variant="offline">
              <strong>{strings.replayScreen.offlineTitle}</strong>
              <div>{strings.replayScreen.offlineBody}</div>
            </Banner>
          ) : null}
          {problem ? <Banner variant="error">{problem}</Banner> : null}

          <p className="replay-run-title">
            {run.name}, {strings.recorderScreen.vehicleLabel[run.vehicle]}, {formatDuration(run.durationS)}
          </p>

          <div className="replay-imu-block">
            <ReplayImuGraph
              samples={result.trace}
              threshold={result.thresholdG}
              markers={markers}
              marks={graphMarks}
              playhead={run.durationS > 0 ? (t - start) / run.durationS : 0}
              label={strings.replayScreen.graphLabel}
              onSeek={(fraction) => setT(start + fraction * run.durationS)}
            />
            <div className="replay-controls" role="group" aria-label={strings.replayScreen.timeline}>
              <span className="replay-time">{formatDuration(t - start)}</span>
              <input
                className="replay-scrub"
                type="range"
                min={start}
                max={start + run.durationS}
                step={0.01}
                value={t}
                aria-label={strings.replayScreen.timeline}
                onChange={(e) => setT(Number(e.target.value))}
              />
              <span className="replay-time">{formatDuration(run.durationS)}</span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => updateMarks([...run.marks, { t: Number(t.toFixed(3)), label: 'pothole' }])}>
              {strings.replayScreen.markHere(formatDuration(t - start))}
            </Button>
          </div>

          <div className="replay-params">
            <label className="replay-slider">
              <span>
                {strings.replayScreen.threshold}
                <span className="replay-slider__val">{formatNumber(thresholdG, 2)}</span>
              </span>
              <input
                type="range"
                min={0.15}
                max={0.8}
                step={0.01}
                value={thresholdG}
                onChange={(e) => setThresholdG(Number(e.target.value))}
              />
            </label>
            <div className="replay-toggle-row">
              <span>{strings.replayScreen.speedGate}</span>
              <Toggle
                checked={result.speedGate}
                disabled={!hasGps || run.vehicle === 'bench'}
                onChange={setSpeedGate}
                label={strings.replayScreen.speedGate}
              />
            </div>
            {!hasGps ? <p className="replay-note">{strings.replayScreen.noGps}</p> : null}
          </div>

          <h2 className="replay-run-title">{strings.replayScreen.resultsTitle}</h2>
          <div className="replay-results" role="status">
            {([
              [strings.replayScreen.hits, String(score.hits)],
              [strings.replayScreen.misses, String(score.misses)],
              [strings.replayScreen.falseAlarms, String(score.falseAlarms)],
              [strings.replayScreen.precision, percent(score.precision)],
              [strings.replayScreen.recall, percent(score.recall)],
              [strings.replayScreen.detections, String(result.detections.length)],
            ] as const).map(([label, value]) => (
              <div key={label} className="replay-results__cell">
                <span className="replay-results__label">{label}</span>
                <span className="replay-results__value">{value}</span>
              </div>
            ))}
          </div>
          <p className="replay-note">{strings.replayScreen.matchNote}</p>

          <Group heading={strings.replayScreen.marksTitle}>
            {score.marks.length === 0 ? (
              <Row title={strings.replayScreen.noMarks} />
            ) : (
              score.marks.map(({ mark, detection }, index) => {
                const time = formatDuration(mark.t - start);
                return (
                  <Row
                    key={`${mark.t}-${index}`}
                    title={`${time}, ${strings.replayScreen.markLabel[mark.label]}`}
                    subtitle={strings.replayScreen.resultFor(detection?.shape ?? null)}
                    trailing={
                      <span className="replay-mark-tools">
                        <select
                          className="replay-select"
                          aria-label={strings.replayScreen.markLabelFor(time)}
                          value={mark.label}
                          onChange={(e) => updateMarks(run.marks.map((m) => (m === mark ? { ...m, label: e.target.value as MarkLabel } : m)))}
                        >
                          {MARK_LABELS.map((label) => (
                            <option key={label} value={label}>{strings.replayScreen.markLabel[label]}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={strings.replayScreen.removeMark(time)}
                          onClick={() => updateMarks(run.marks.filter((m) => m !== mark))}
                        >
                          <Icon name="close" size={20} />
                        </button>
                      </span>
                    }
                  />
                );
              })
            )}
          </Group>

          <div className="replay-actions">
            <Button
              variant="primary"
              size="sm"
              onClick={() => void shareOrDownload(replayEventsCsv(run, score), `${run.name}_replay_events.csv`, 'text/csv')}
            >
              {strings.replayScreen.exportCsv}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void shareOrDownload(JSON.stringify(summary, null, 2), `${run.name}_summary.json`, 'application/json')}
            >
              {strings.replayScreen.exportSummary}
            </Button>
            <Button variant="plain" size="sm" onClick={() => fileRef.current?.click()}>
              {strings.recorderScreen.openFile}
            </Button>
          </div>
          {filePicker}
        </div>
      </div>
    </div>
  );
}
