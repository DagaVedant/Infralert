import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { Skeleton } from '../components/Skeleton';
import {
  benchVenue,
  type BenchDecision,
  type BenchInjectKind,
} from '../data/mock';
import { createPrng } from '../lib/prng';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatNumber } from '../lib/format';
import { strings } from '../strings';
import './BenchScreen.css';

let benchSeq = 0;

function decide(kind: BenchInjectKind): BenchDecision {
  const rand = createPrng(Date.now() + benchSeq++);
  if (kind === 'pothole') {
    const peak = 0.55 + rand() * 0.5;
    return {
      id: `b${benchSeq}`,
      kind,
      shape: 'pothole',
      severity: peak > 1.1 ? 'high' : peak > 0.75 ? 'medium' : 'low',
      accepted: true,
      reason: 'Trough then peak; speed gate off in bench mode',
      peak_g: Number(peak.toFixed(2)),
      duration_s: Number((0.1 + rand() * 0.08).toFixed(3)),
    };
  }
  if (kind === 'bump') {
    const peak = 0.7 + rand() * 0.5;
    return {
      id: `b${benchSeq}`,
      kind,
      shape: 'bump',
      severity: peak > 1.2 ? 'high' : 'medium',
      accepted: true,
      reason: 'Peak then trough; longer than spike window',
      peak_g: Number(peak.toFixed(2)),
      duration_s: Number((0.35 + rand() * 0.2).toFixed(3)),
    };
  }
  const peak = 1.0 + rand() * 1.2;
  const accept = peak < 2.2;
  return {
    id: `b${benchSeq}`,
    kind,
    shape: 'spike',
    severity: peak > 1.8 ? 'high' : 'medium',
    accepted: accept,
    reason: accept
      ? 'Short spike under spikeMaxS; accepted as rock-like debris'
      : 'Spike too sharp for road surface; rejected as handling noise',
    peak_g: Number(peak.toFixed(2)),
    duration_s: Number((0.02 + rand() * 0.04).toFixed(3)),
  };
}

export function BenchScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const [latest, setLatest] = useState<BenchDecision | null>(null);
  const [history, setHistory] = useState<BenchDecision[]>([]);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  const inject = (kind: BenchInjectKind) => {
    const d = decide(kind);
    setLatest(d);
    setHistory((prev) => [d, ...prev]);
  };

  const accepted = history.filter((h) => h.accepted).length;
  const rejected = history.length - accepted;

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.benchScreen.title} />
        <div className="screen-scroll">
          <Skeleton rows={5} />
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
                title={strings.benchScreen.shape}
                trailing={latest.shape}
              />
              <Row
                title={strings.benchScreen.severity}
                trailing={strings.severity[latest.severity]}
              />
              <Row
                title={strings.benchScreen.decision}
                trailing={
                  latest.accepted
                    ? strings.benchScreen.accepted
                    : strings.benchScreen.rejected
                }
              />
              <Row title={strings.benchScreen.peak} trailing={`${formatNumber(latest.peak_g, 2)} g`} />
              <Row
                title={strings.benchScreen.duration}
                trailing={`${formatNumber(latest.duration_s, 3)} s`}
              />
              <Row title={strings.benchScreen.reason} subtitle={latest.reason} />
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
      </div>
    </div>
  );
}
