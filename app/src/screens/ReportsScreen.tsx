import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { driveOutboxItems, manualReports, trips } from '../data/mock';
import type { ReportState } from '../data/types';
import { backendConfigured, fetchMyReports, simulatedData } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import { formatRelativeDate } from '../lib/format';
import { pendingReports, QUEUE_CHANGED, sentReports } from '../lib/reportQueue';
import { strings } from '../strings';
import { IncidentReportsLink } from './incidents/IncidentReportsLink';
import './ReportsScreen.css';

type Filter = 'all' | ReportState;

type ListItem = {
  id: string;
  kind: 'manual' | 'drive';
  title: string;
  subtitle: string;
  state: ReportState;
  updated_at: string;
  error?: string;
};

function stateLabel(state: ReportState): string {
  if (state === 'draft') return strings.reports.stateDraft;
  if (state === 'queued') return strings.reports.stateQueued;
  if (state === 'submitted') return strings.reports.stateSent;
  return strings.reports.stateFailed;
}

function stateIcon(state: ReportState): string {
  if (state === 'draft') return 'edit_note';
  if (state === 'queued') return 'schedule';
  if (state === 'submitted') return 'cloud_done';
  return 'error';
}

function shapeTitle(shape: string, severity: string): string {
  const shapeLabel =
    shape === 'pothole'
      ? strings.category.pothole
      : shape === 'bump'
        ? 'Bump'
        : 'Spike';
  return `${shapeLabel}, ${strings.severity[severity as 'low' | 'medium' | 'high']}`;
}

export function ReportsScreen() {
  const demo = useDemoState();
  const live = isLive(demo) && backendConfigured;
  const navigate = useNavigate();
  const [remoteReports, setRemoteReports] = useState<Awaited<ReturnType<typeof fetchMyReports>> | null>(null);
  const [remoteError, setRemoteError] = useState(false);
  const loading = isLoading(demo) ||
    (live && remoteReports === null && !remoteError);
  const empty = isEmpty(demo);
  const [queued, setQueued] = useState(pendingReports);
  const [sentHere, setSentHere] = useState(sentReports);
  // queued reports live on this phone, so a failed server fetch must not hide them
  const error = isError(demo) ||
    (remoteError && queued.length === 0 && sentHere.length === 0);
  const offline = isOffline(demo);
  const [filter, setFilter] = useState<Filter>('all');
  const [retrying, setRetrying] = useState<string | null>(null);

  const [sent, setSent] = useState(0);

  useEffect(() => {
    const refresh = () => {
      setQueued(pendingReports());
      setSentHere(sentReports());
      setSent((n) => n + 1);
    };
    window.addEventListener(QUEUE_CHANGED, refresh);
    return () => window.removeEventListener(QUEUE_CHANGED, refresh);
  }, []);

  useEffect(() => {
    if (!live) return;
    let active = true;
    fetchMyReports().then((items) => {
      if (active) {
        setRemoteReports(items);
        setRemoteError(false);
      }
    }).catch(() => {
      if (active) setRemoteError(true);
    });
    return () => {
      active = false;
    };
  }, [live, sent]);

  const items = useMemo<ListItem[]>(() => {
    if (empty) return [];
    const manualSource = live ? remoteReports ?? [] : manualReports;
    const manuals: ListItem[] = manualSource.map((r) => {
      if ('createdAt' in r) {
        return {
          id: r.id,
          kind: 'manual',
          title: strings.report.categoryLabels[r.category],
          subtitle: `${strings.reports.kindManual} - ${formatRelativeDate(r.createdAt)}`,
          state: 'submitted' as const,
          updated_at: r.createdAt,
        };
      }
      return {
        id: r.id,
        kind: 'manual',
        title: strings.report.categoryLabels[r.category],
        subtitle: `${strings.reports.kindManual} - ${formatRelativeDate(r.updated_at)}`,
        state: r.state,
        updated_at: r.updated_at,
        error: r.error,
      };
    });
    // reports this phone sent that the server list does not show (offline, or not loaded yet)
    const onServer = new Set((remoteReports ?? []).map((r) => r.reportId));
    const sentLocally: ListItem[] = live
      ? sentHere.filter((r) => !onServer.has(r.reportId)).map((r) => ({
        id: `sent-${r.reportId}`,
        kind: 'manual',
        title: strings.report.categoryLabels[r.category],
        subtitle: `${strings.reports.kindManual} - ${formatRelativeDate(r.sentAt)}`,
        state: 'submitted' as const,
        updated_at: r.sentAt,
      }))
      : [];
    const driveSource = live ? [] : driveOutboxItems;
    const drives: ListItem[] = driveSource.map((d) => ({
      id: d.id,
      kind: 'drive',
      title: shapeTitle(d.shape, d.severity),
      subtitle: `${strings.reports.kindDrive} - ${formatRelativeDate(d.updated_at)}`,
      state: d.state,
      updated_at: d.updated_at,
      error: d.error,
    }));
    const waiting: ListItem[] = queued.map((q) => ({
      id: `queued-${q.queuedAt}`,
      kind: 'manual',
      title: strings.report.categoryLabels[q.category],
      subtitle: `${strings.reports.kindManual} - ${formatRelativeDate(q.queuedAt)}`,
      state: q.error ? 'failed' : 'queued',
      updated_at: q.queuedAt,
      error: q.error,
    }));
    return [...waiting, ...sentLocally, ...manuals, ...drives].sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
    );
  }, [empty, live, queued, remoteReports, sentHere]);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((i) => i.state === filter);
  }, [items, filter]);

  if (loading) {
    return (
      <div className="screen">
        <AppBar title={strings.reports.title} centerTitle />
        <div className="screen-scroll">
          <Skeleton rows={7} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar title={strings.reports.title} centerTitle />
        <div className="screen-scroll">
          <IncidentReportsLink />
          <EmptyState
            icon="error"
            title={strings.reports.errorTitle}
            body={strings.reports.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty || items.length === 0) {
    return (
      <div className="screen">
        <AppBar title={strings.reports.title} centerTitle />
        <div className="screen-scroll">
          <IncidentReportsLink />
          <EmptyState
            icon="assignment"
            title={strings.reports.emptyTitle}
            body={strings.reports.emptyBody}
            actionLabel={strings.reports.emptyAction}
            onAction={() => navigate('/report')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <AppBar title={strings.reports.title} centerTitle />
      <div className="screen-scroll">
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.reports.offlineTitle}</strong>
            <div>{strings.reports.offlineBody}</div>
          </Banner>
        ) : null}

        <IncidentReportsLink />

        <div className="reports-filters">
          <Segmented
            label={strings.reports.title}
            value={filter}
            options={[
              { value: 'all', label: strings.reports.filterAll },
              { value: 'draft', label: strings.reports.filterDrafts },
              { value: 'queued', label: strings.reports.filterQueued },
              { value: 'submitted', label: strings.reports.filterSent },
              { value: 'failed', label: strings.reports.filterFailed },
            ]}
            onChange={(v) => setFilter(v as Filter)}
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon="filter_list_off"
            title={strings.reports.emptyTitle}
            body={strings.reports.emptyBody}
            actionLabel={strings.reports.emptyAction}
            onAction={() => navigate('/report')}
          />
        ) : (
          <Group>
            {filtered.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                subtitle={
                  item.error ? `${item.error} - ${item.subtitle}` : item.subtitle
                }
                trailing={
                  item.state === 'failed' ? (
                    <span className="reports-retry">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={retrying === item.id}
                        onClick={() => {
                          setRetrying(item.id);
                          window.setTimeout(() => setRetrying(null), 900);
                        }}
                      >
                        {strings.reports.retry}
                      </Button>
                    </span>
                  ) : (
                    <span
                      className="reports-state"
                      aria-label={stateLabel(item.state)}
                    >
                      <Icon name={stateIcon(item.state)} size={18} />
                      {stateLabel(item.state)}
                    </span>
                  )
                }
              />
            ))}
          </Group>
        )}

        {!simulatedData ? null : (
          <Group>
            {trips.map((trip) => (
              <Row
                key={trip.id}
                title={strings.reports.sampleTrip}
                subtitle={formatRelativeDate(trip.started_at)}
                onClick={() => navigate(`/trip/${trip.id}/review`)}
              />
            ))}
          </Group>
        )}
      </div>
    </div>
  );
}
