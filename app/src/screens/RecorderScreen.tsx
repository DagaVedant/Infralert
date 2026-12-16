import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { recorderLive, recorderSeedMarks, type RecorderMark, type RecorderMarkType } from '../data/mock';
import { isEmpty, isError, isLive, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDuration, formatNumber } from '../lib/format';
import { strings } from '../strings';
import { LiveRecorder } from './recorder/LiveRecorder';
import './RecorderScreen.css';

type Phase = 'idle' | 'recording' | 'saved';

export function RecorderScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [markType, setMarkType] = useState<RecorderMarkType>('pothole');
  const [marks, setMarks] = useState<RecorderMark[]>([]);
  const [exported, setExported] = useState(false);
  const [markFlash, setMarkFlash] = useState(false);
  const startedAt = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  useEffect(() => {
    if (phase !== 'recording') {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      return;
    }
    startedAt.current = performance.now() - elapsed * 1000;
    timerRef.current = window.setInterval(() => {
      if (startedAt.current == null) return;
      setElapsed((performance.now() - startedAt.current) / 1000);
    }, 200);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLive(state)) return <LiveRecorder offline={offline} />;

  const startRecording = () => {
    setMarks([]);
    setElapsed(0);
    setExported(false);
    setPhase('recording');
  };

  const stopRecording = () => {
    setPhase('saved');
  };

  const addMark = () => {
    if (phase !== 'recording') return;
    const id = `m${Date.now()}`;
    setMarks((prev) => [...prev, { id, t: elapsed, label: markType }]);
    setMarkFlash(true);
    window.setTimeout(() => setMarkFlash(false), 180);
  };

  const exportRun = () => {
    const payload = {
      vehicle: recorderLive.vehicle,
      duration_s: Number(elapsed.toFixed(2)),
      sample_hz: recorderLive.sample_hz,
      gps_accuracy_m: recorderLive.gps_accuracy_m,
      marks,
      exported_at: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `infralert-run-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExported(true);
  };

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.recorderScreen.title} />
        <div className="screen-scroll">
          <Skeleton rows={5} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.recorderScreen.title} />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.recorderScreen.errorTitle}</strong>
            <div>{strings.recorderScreen.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.recorderScreen.errorTitle}
            body={strings.recorderScreen.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.recorderScreen.title} />
        <div className="screen-scroll">
          <EmptyState
            icon="radio_button_checked"
            title={strings.recorderScreen.emptyTitle}
            body={strings.recorderScreen.emptyBody}
            actionLabel={strings.recorderScreen.start}
            onAction={startRecording}
          />
        </div>
      </div>
    );
  }

  const listMarks = phase === 'idle' ? recorderSeedMarks : marks;

  return (
    <div className="screen">
      <AppBar showBack title={strings.recorderScreen.title} />
      <div className="screen-scroll recorder-screen">
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.recorderScreen.offlineTitle}</strong>
            <div>{strings.recorderScreen.offlineBody}</div>
          </Banner>
        ) : null}

        <Banner variant="info">{strings.recorderScreen.passengerNote}</Banner>

        <div className="recorder-status" role="status">
          <p className="recorder-status__phase">
            {phase === 'recording'
              ? strings.recorderScreen.recording
              : phase === 'saved'
                ? strings.recorderScreen.savedTitle
                : strings.recorderScreen.idle}
          </p>
          <p className="recorder-status__time">{formatDuration(elapsed)}</p>
          <div className="recorder-metrics">
            <div>
              <span className="recorder-metrics__label">{strings.recorderScreen.sampleRate}</span>
              <span className="recorder-metrics__value">
                {strings.recorderScreen.hz(formatNumber(recorderLive.sample_hz, 0))}
              </span>
            </div>
            <div>
              <span className="recorder-metrics__label">{strings.recorderScreen.gpsAccuracy}</span>
              <span className="recorder-metrics__value">
                {strings.recorderScreen.accuracy(
                  formatNumber(recorderLive.gps_accuracy_m, 1),
                )}
              </span>
            </div>
          </div>
        </div>

        {phase === 'idle' ? (
          <Button variant="primary" onClick={startRecording}>
            {strings.recorderScreen.start}
          </Button>
        ) : null}

        {phase === 'recording' ? (
          <>
            <Button variant="destructive" onClick={stopRecording}>
              {strings.recorderScreen.stop}
            </Button>

            <Segmented
              label={strings.recorderScreen.markType}
              value={markType}
              options={[
                { value: 'pothole', label: strings.recorderScreen.markLabel.pothole },
                { value: 'bump', label: strings.recorderScreen.markLabel.bump },
                { value: 'rock', label: strings.recorderScreen.markLabel.rock },
                { value: 'other', label: strings.recorderScreen.markLabel.other },
              ]}
              onChange={(v) => setMarkType(v as RecorderMarkType)}
            />

            <button
              type="button"
              className={`recorder-mark${markFlash ? ' flash' : ''}`}
              onClick={addMark}
            >
              {strings.recorderScreen.mark}
            </button>
          </>
        ) : null}

        {phase === 'saved' ? (
          <>
            <p className="recorder-saved-body">{strings.recorderScreen.savedBody}</p>
            <Button variant="primary" onClick={exportRun}>
              {strings.recorderScreen.exportRun}
            </Button>
            {exported ? (
              <p className="recorder-exported" role="status">
                {strings.recorderScreen.exported}
              </p>
            ) : null}
            <Button variant="secondary" onClick={startRecording}>
              {strings.recorderScreen.startAnother}
            </Button>
          </>
        ) : null}

        <Group heading={strings.recorderScreen.marksTitle}>
          {listMarks.length === 0 ? (
            <Row title={strings.recorderScreen.noMarks} />
          ) : (
            listMarks.map((m) => (
              <Row
                key={m.id}
                title={strings.recorderScreen.markLabel[m.label]}
                trailing={formatDuration(m.t)}
              />
            ))
          )}
        </Group>
      </div>
    </div>
  );
}
