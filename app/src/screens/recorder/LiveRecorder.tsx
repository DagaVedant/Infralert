import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Button } from '../../components/Button';
import { Group } from '../../components/Group';
import { Row } from '../../components/Row';
import { Segmented } from '../../components/Segmented';
import type { Vehicle } from '../../data/types';
import { formatDuration, formatNumber, formatRelativeDate } from '../../lib/format';
import { nextRunName, runSizeBytes, type MarkLabel, type RecordedRun } from '../../lib/runs/run';
import { runFromFiles, runZip } from '../../lib/runs/runFiles';
import { deleteRun, listRuns, RUNS_CHANGED, saveRun } from '../../lib/runs/runStore';
import { formatBytes, shareOrDownload } from '../../lib/runs/shareFile';
import { useRunRecorder } from '../../lib/runs/useRunRecorder';
import { getSettings } from '../../lib/settings';
import { uuid } from '../../lib/uuid';
import { strings } from '../../strings';

const VEHICLES: Vehicle[] = ['car', 'bike', 'walk', 'bench'];

/** The recorder's mark types, saved with the labels the replay tools use. */
const MARK_TYPES: { value: MarkLabel; label: string }[] = [
  { value: 'pothole', label: strings.recorderScreen.markLabel.pothole },
  { value: 'speedbump', label: strings.recorderScreen.markLabel.bump },
  { value: 'rock', label: strings.recorderScreen.markLabel.rock },
  { value: 'mark', label: strings.recorderScreen.markLabel.other },
];

export function LiveRecorder({ offline }: { offline: boolean }) {
  const navigate = useNavigate();
  const recorder = useRunRecorder();
  const [vehicle, setVehicle] = useState<Vehicle>('car');
  const [markType, setMarkType] = useState<MarkLabel>('pothole');
  const [markFlash, setMarkFlash] = useState(false);
  const [runs, setRuns] = useState<RecordedRun[]>([]);
  const [saved, setSaved] = useState<RecordedRun | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [exported, setExported] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recording = recorder.status === 'recording';

  useEffect(() => {
    const refresh = () => {
      void listRuns().then(setRuns).catch(() => setRuns([]));
    };
    refresh();
    window.addEventListener(RUNS_CHANGED, refresh);
    return () => window.removeEventListener(RUNS_CHANGED, refresh);
  }, []);

  const start = () => {
    setSaved(null);
    setNotice(null);
    setProblem(null);
    setExported(false);
    void recorder.start(vehicle);
  };

  const stop = async () => {
    const run = recorder.stop(nextRunName(runs.map((r) => r.name)));
    if (!run) {
      setProblem(strings.recorderScreen.nothingRecorded);
      return;
    }
    try {
      const removed = await saveRun(run, getSettings().replayCapMb * 1_000_000);
      setSaved(run);
      setNotice(removed.length ? strings.recorderScreen.capRemoved(removed.join(', ')) : null);
    } catch {
      setProblem(strings.recorderScreen.saveError);
    }
  };

  const mark = (label: MarkLabel) => {
    if (!recording) return;
    recorder.addMark(label);
    setMarkFlash(true);
    window.setTimeout(() => setMarkFlash(false), 180);
  };

  const exportRun = async (run: RecordedRun) => {
    await shareOrDownload(runZip(run) as BlobPart, `${run.name}.zip`, 'application/zip');
    setExported(true);
  };

  const openFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (!files.length) return;
    setProblem(null);
    try {
      const run = await runFromFiles(files, uuid(), nextRunName(runs.map((r) => r.name)));
      await saveRun(run, getSettings().replayCapMb * 1_000_000);
      navigate(`/replay/${run.id}`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : strings.recorderScreen.openFileError);
    }
  };

  return (
    <div className="screen">
      <AppBar showBack title={strings.recorderScreen.title} />
      <div
        className="screen-scroll recorder-screen"
        onTouchStart={(event) => {
          // two-finger tap anywhere drops a plain mark (spec 17.1)
          if (recording && event.touches.length >= 2) mark('mark');
        }}
      >
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.recorderScreen.offlineTitle}</strong>
            <div>{strings.recorderScreen.offlineBody}</div>
          </Banner>
        ) : null}

        <Banner variant="info">{strings.recorderScreen.passengerNote}</Banner>

        {recorder.status === 'motion_off' ? (
          <Banner variant="error">
            <strong>{strings.recorderScreen.motionOffTitle}</strong>
            <div>{strings.recorderScreen.motionOffBody}</div>
          </Banner>
        ) : null}
        {problem ? <Banner variant="error">{problem}</Banner> : null}

        {!recording ? (
          <Segmented
            label={strings.recorderScreen.vehicle}
            value={vehicle}
            options={VEHICLES.map((v) => ({ value: v, label: strings.recorderScreen.vehicleLabel[v] }))}
            onChange={(v) => setVehicle(v as Vehicle)}
          />
        ) : null}

        <div className="recorder-status" role="status">
          <p className="recorder-status__phase">
            {recording
              ? strings.recorderScreen.recording
              : recorder.status === 'starting'
                ? strings.recorderScreen.starting
                : saved
                  ? strings.recorderScreen.savedTitle
                  : strings.recorderScreen.idle}
          </p>
          <p className="recorder-status__time">{formatDuration(recorder.elapsed)}</p>
          <div className="recorder-metrics">
            <div>
              <span className="recorder-metrics__label">{strings.recorderScreen.sampleRate}</span>
              <span className="recorder-metrics__value">
                {recorder.sampleHz === null ? '-' : strings.recorderScreen.hz(formatNumber(recorder.sampleHz, 0))}
              </span>
            </div>
            <div>
              <span className="recorder-metrics__label">{strings.recorderScreen.gpsAccuracy}</span>
              <span className="recorder-metrics__value">
                {recorder.accuracyM === null
                  ? strings.recorderScreen.noFix
                  : strings.recorderScreen.accuracy(formatNumber(recorder.accuracyM, 1))}
              </span>
            </div>
          </div>
        </div>

        {recording ? (
          <>
            <Button variant="destructive" onClick={() => void stop()}>
              {strings.recorderScreen.stop}
            </Button>
            <Segmented
              label={strings.recorderScreen.markType}
              value={markType}
              options={MARK_TYPES}
              onChange={(v) => setMarkType(v as MarkLabel)}
            />
            <button
              type="button"
              className={`recorder-mark${markFlash ? ' flash' : ''}`}
              onClick={() => mark(markType)}
            >
              {strings.recorderScreen.mark}
            </button>
            <p className="recorder-saved-body">{strings.recorderScreen.twoFingerHint}</p>
          </>
        ) : (
          <Button variant="primary" disabled={recorder.status === 'starting'} onClick={start}>
            {saved ? strings.recorderScreen.startAnother : strings.recorderScreen.start}
          </Button>
        )}

        {saved && !recording ? (
          <>
            <p className="recorder-saved-body">{strings.recorderScreen.savedAs(saved.name)}</p>
            {notice ? <p className="recorder-saved-body">{notice}</p> : null}
            <Button variant="secondary" onClick={() => void exportRun(saved)}>
              {strings.recorderScreen.exportRun}
            </Button>
            <Button variant="secondary" onClick={() => navigate(`/replay/${saved.id}`)}>
              {strings.recorderScreen.openReplay}
            </Button>
            {exported ? (
              <p className="recorder-exported" role="status">
                {strings.recorderScreen.exportedZip}
              </p>
            ) : null}
          </>
        ) : null}

        <Group heading={strings.recorderScreen.marksTitle}>
          {recorder.marks.length === 0 ? (
            <Row title={strings.recorderScreen.noMarks} />
          ) : (
            recorder.marks.map((m, i) => (
              <Row
                key={`${m.t}-${i}`}
                title={strings.replayScreen.markLabel[m.label]}
                trailing={formatDuration(m.t)}
              />
            ))
          )}
        </Group>

        <Group heading={strings.recorderScreen.runsTitle}>
          {runs.length === 0 ? (
            <Row title={strings.recorderScreen.noRuns} />
          ) : (
            runs.map((run) => (
              <div key={run.id} className="recorder-run">
                <Row
                  chevron
                  to={`/replay/${run.id}`}
                  title={`${run.name}, ${strings.recorderScreen.vehicleLabel[run.vehicle]}`}
                  subtitle={strings.recorderScreen.runMeta(
                    formatRelativeDate(run.startedAt),
                    formatDuration(run.durationS),
                    formatBytes(runSizeBytes(run)),
                    run.marks.length,
                  )}
                />
                <div className="recorder-run__actions">
                  <Button
                    variant="plain"
                    size="sm"
                    aria-label={strings.recorderScreen.exportNamed(run.name)}
                    onClick={() => void exportRun(run)}
                  >
                    {strings.recorderScreen.exportRun}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    aria-label={strings.recorderScreen.deleteNamed(run.name)}
                    onClick={() => void deleteRun(run.id)}
                  >
                    {strings.recorderScreen.delete}
                  </Button>
                </div>
              </div>
            ))
          )}
        </Group>

        <input
          ref={fileRef}
          type="file"
          accept=".zip,.csv,.json,application/zip,text/csv"
          multiple
          hidden
          onChange={(event) => void openFiles(event)}
        />
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          {strings.recorderScreen.openFile}
        </Button>
      </div>
    </div>
  );
}
